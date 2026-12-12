const crypto = require('crypto');
const {
  CampaignDraftAdSet,
  CampaignDraft,
  CampaignDraftAd,
  Creative,
  Carousel,
  Video,
} = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { generateHooks } = require('./hookGeneration.service');
const { createHook } = require('./hook.service');
const { generateAdCopy } = require('./adCopyGeneration.service');
const { VALID_CTA_TYPES } = require('./campaignBuilder.service');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const MAX_HOOK_TYPES = 5;
const MAX_CREATIVES = 5;
const MAX_CTAS = 3;
const MAX_COMBINATIONS = 40; // keeps the matrix genuinely reviewable, not an uncontrolled explosion

const getAdSetForEditing = async (organizationId, adSetId) => {
  const adSet = await CampaignDraftAdSet.findOne({
    where: { id: adSetId },
    include: [{ model: CampaignDraft, as: 'campaignDraft', where: { organizationId } }],
  });
  if (!adSet) throw new AppError('Ad set not found.', 404, 'NOT_FOUND');
  if (adSet.campaignDraft.status !== 'draft') {
    throw new AppError('This campaign has already been approved - creative testing only applies to drafts still under review.', 400, 'VALIDATION_ERROR');
  }
  return adSet;
};

const resolveCreativeLabel = async (organizationId, sourceType, sourceId) => {
  const model = { creative: Creative, carousel: Carousel, video: Video }[sourceType];
  if (!model) return null;
  const record = await model.findOne({ where: { id: sourceId, organizationId } });
  if (!record) return null;
  return record.prompt || record.topic || `${sourceType} #${sourceId}`;
};

// Generates the full N-hooks x M-creatives x K-CTAs matrix as a PREVIEW
// only - nothing persisted here. Efficient by design: one AI-generated
// copy per hook (reusing the exact pattern from Variant Testing), then
// mechanically expanded against the chosen creatives and CTAs, rather
// than an independent AI call per combination.
const generateTestMatrix = async (organizationId, userId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const adSet = await getAdSetForEditing(organizationId, data.adSetId);

  if (!data.hookTypes?.length || data.hookTypes.length > MAX_HOOK_TYPES) {
    throw new AppError(`Pick between 1 and ${MAX_HOOK_TYPES} hook types.`, 400, 'VALIDATION_ERROR');
  }
  if (!data.creativeSelections?.length || data.creativeSelections.length > MAX_CREATIVES) {
    throw new AppError(`Pick between 1 and ${MAX_CREATIVES} creative assets.`, 400, 'VALIDATION_ERROR');
  }
  if (!data.ctaTypes?.length || data.ctaTypes.length > MAX_CTAS) {
    throw new AppError(`Pick between 1 and ${MAX_CTAS} CTA types.`, 400, 'VALIDATION_ERROR');
  }
  const invalidCta = data.ctaTypes.find((c) => !VALID_CTA_TYPES.includes(c));
  if (invalidCta) throw new AppError(`"${invalidCta}" is not a valid CTA type.`, 400, 'VALIDATION_ERROR');

  const totalCombinations = data.hookTypes.length * data.creativeSelections.length * data.ctaTypes.length;
  if (totalCombinations > MAX_COMBINATIONS) {
    throw new AppError(
      `That would generate ${totalCombinations} combinations - please narrow your selections to ${MAX_COMBINATIONS} or fewer total.`,
      400,
      'VALIDATION_ERROR'
    );
  }

  // Validate every referenced creative actually exists up front, before
  // spending any AI calls.
  for (const sel of data.creativeSelections) {
    const label = await resolveCreativeLabel(organizationId, sel.sourceType, sel.sourceId);
    if (!label) throw new AppError(`Creative asset ${sel.sourceType} #${sel.sourceId} not found.`, 404, 'NOT_FOUND');
  }

  // One AI call gets all 10 hook types at once - filter to what was requested.
  const allHooks = await generateHooks(organizationId, userId, data.topic, data.pillarName);
  const selectedHooks = allHooks.filter((h) => data.hookTypes.includes(h.type));
  if (selectedHooks.length === 0) {
    throw new AppError('None of the requested hook types came back in the generated set. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  // One distinct ad copy per hook - NOT per combination. Each hook is
  // persisted immediately (same as Variant Testing) so generateAdCopy can
  // anchor the copy to its real, stored text via a real hook ID - hooks
  // are a reusable content-library asset independent of which specific
  // ad combinations end up selected below. generateAdCopy automatically
  // pulls in the latest Creative DNA findings itself, no need to fetch
  // and pass it here.
  const copyByHookType = {};
  for (const hookData of selectedHooks) {
    const hook = await createHook(organizationId, userId, {
      text: hookData.text,
      hookType: hookData.type,
      topic: data.topic,
      pillarName: data.pillarName || null,
      source: 'ai_generated',
    });
    const variations = await generateAdCopy(organizationId, userId, {
      topic: data.topic,
      productName: data.productName,
      hookId: hook.id,
      count: 1,
    });
    copyByHookType[hookData.type] = { hookText: hookData.text, ...variations[0] };
  }

  // Mechanical expansion - hooks x creatives x CTAs.
  const testBatchId = crypto.randomUUID();
  const variations = [];
  for (const hookType of data.hookTypes) {
    const copy = copyByHookType[hookType];
    if (!copy) continue;
    for (const sel of data.creativeSelections) {
      for (const ctaType of data.ctaTypes) {
        variations.push({
          testBatchId,
          name: `${hookType} × ${sel.sourceType}#${sel.sourceId} × ${ctaType}`,
          headline: copy.headline,
          primaryText: copy.primaryText,
          description: copy.description,
          ctaType,
          creativeSourceType: sel.sourceType,
          creativeSourceId: sel.sourceId,
          hookType,
        });
      }
    }
  }

  return { adSetId: adSet.id, testBatchId, variations };
};

// Persists only the variations the person actually selected from the
// preview - reuses the SAME CampaignDraftAd table Step 33 already builds
// on, since these become real, ordinary ads within the ad set once added.
const addSelectedVariations = async (organizationId, userId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const adSet = await getAdSetForEditing(organizationId, data.adSetId);

  if (!data.variations?.length) {
    throw new AppError('No variations selected.', 400, 'VALIDATION_ERROR');
  }

  // New test ads go to the same page as the ad set's existing ads (a test of wording or picture is about one product), not back to the business website.
  const sibling = await CampaignDraftAd.findOne({ where: { campaignDraftAdSetId: adSet.id }, order: [['id', 'ASC']], attributes: ['destinationUrl'] });
  const created = [];
  for (const v of data.variations) {
    const ad = await CampaignDraftAd.create({
      campaignDraftAdSetId: adSet.id,
      name: v.name,
      headline: v.headline,
      primaryText: v.primaryText,
      description: v.description,
      ctaType: v.ctaType,
      destinationUrl: (sibling && sibling.destinationUrl) || null,
      creativeSourceType: v.creativeSourceType,
      creativeSourceId: v.creativeSourceId,
      testBatchId: v.testBatchId,
      hookType: v.hookType,
    });
    created.push(ad);
  }
  return created;
};

module.exports = { generateTestMatrix, addSelectedVariations, MAX_HOOK_TYPES, MAX_CREATIVES, MAX_CTAS, MAX_COMBINATIONS };
