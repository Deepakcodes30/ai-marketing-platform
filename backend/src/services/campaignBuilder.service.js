const axios = require('axios');
const {
  CampaignDraft,
  CampaignDraftAdSet,
  CampaignDraftAd,
  MetaAdAccount,
  CampaignPlan,
  Creative,
  Carousel,
  Video,
  SocialAccount,
  Organization,
  Product,
} = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { decrypt } = require('../utils/tokenEncryption.util');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { getLatestDnaContext } = require('./creativeDna.service');
const { generateCreative } = require('./creativeGeneration.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const env = require('../config/env');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const MARKETING_BASE = `https://graph.facebook.com/${env.meta.marketingApiVersion}`;

const VALID_OBJECTIVES = [
  'OUTCOME_AWARENESS',
  'OUTCOME_TRAFFIC',
  'OUTCOME_ENGAGEMENT',
  'OUTCOME_LEADS',
  'OUTCOME_APP_PROMOTION',
  'OUTCOME_SALES',
];
const VALID_CTA_TYPES = ['SHOP_NOW', 'LEARN_MORE', 'SIGN_UP', 'DOWNLOAD', 'BOOK_NOW', 'CONTACT_US', 'SUBSCRIBE', 'GET_OFFER'];

const SYSTEM_PROMPT = `You are building a concrete, launch-ready Meta Ads campaign structure. You will be given the business's real context, a budget, a goal, and a list of REAL, ALREADY-EXISTING creative assets (images/carousels/videos this business has already generated) with their IDs.

Rules:
- "objective" MUST be exactly one of: ${VALID_OBJECTIVES.join(', ')}
- Create 2-3 ad sets, each testing a genuinely different audience angle (not near-duplicates)
- Each ad set's targeting must be a real, valid Meta targeting object shape, e.g. {"geo_locations":{"countries":["IN"]},"age_min":25,"age_max":45,"interests":[{"id":"...", "name":"..."}]} - if you don't have real interest IDs, omit "interests" and rely on geo/age/gender only, don't invent fake interest IDs
- Each ad set gets exactly 1 ad for this version
- Each ad MUST reference one of the provided existing creative asset IDs by sourceType and sourceId - never invent a creative
- "ctaType" MUST be exactly one of: ${VALID_CTA_TYPES.join(', ')}
- Budget across ad sets must sum to no more than the total given budget

Respond with ONLY a JSON object matching exactly this shape:
{
  "name": "string - campaign name",
  "objective": "<one of the objectives above>",
  "adSets": [
    {
      "name": "string",
      "dailyBudget": number,
      "targeting": { ...real targeting object... },
      "optimizationGoal": "string, e.g. OFFSITE_CONVERSIONS or LINK_CLICKS or REACH",
      "billingEvent": "string, e.g. IMPRESSIONS",
      "ad": {
        "name": "string",
        "headline": "string",
        "primaryText": "string",
        "description": "string",
        "ctaType": "<one of the CTA types above>",
        "creativeSourceType": "creative|carousel|video",
        "creativeSourceId": <number, one of the provided existing asset IDs>
      }
    }
  ]
}`;

// Draft generation only - zero Meta API calls happen here. Everything is
// persisted to our own database and reviewed before any real object is
// created on Meta.

// Genuinely generates NEW creative assets for this campaign, rather than
// requiring the person to have pre-made something in Creative Studio
// first - the actual gap this closes. Reuses the exact same generation
// service Creative Studio and the Content Batch Generator both call, so
// a real product photo is still required (the same deliberate rule that
// keeps generated creative grounded in the real business, not a
// hallucination) - this function just makes fresh generation part of the
// one-click campaign flow instead of a separate manual step.
//
// Calls generateCreative exactly once - it already produces several
// independent candidates per call internally, so looping this would
// multiply real AI image generation calls unnecessarily (confirmed
// directly: a naive 3-call loop against a 3-candidates-per-call service
// produced 9 images, not the intended 3).
// Same real pattern already proven in Content Batch Generator, adapted
// for a campaign's shape (one goal description, not a day-by-day topic).
// An explicit product still wins outright; this only runs when the
// caller genuinely didn't pick one.
// Same modest, deterministic fallback as Content Batch Generator's
// identical mechanism - only used if the real AI decision genuinely
// fails twice in a row, so a campaign creative generation never ends up
// with no product purely because of a transient AI issue.
const keywordFallbackProductMatchForCampaign = (goalDescription, products) => {
  if (!products.length) return null;
  const haystack = goalDescription.toLowerCase();
  const scored = products.map((p) => {
    const words = `${p.name} ${p.category || ''} ${p.usp || ''} ${p.targetAudience || ''}`
      .toLowerCase()
      .split(/\W+/)
      .filter((w) => w.length > 3);
    const score = words.filter((w) => haystack.includes(w)).length;
    return { product: p, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored[0].product.name;
};

const requestCampaignProductMatch = async (goalDescription, products, maxTokens) => {
  const raw = await aiProvider.generateText({
    system:
      'You are deciding which ONE real product from a catalogue is the genuine best fit for an ad campaign\'s goal. Base this on the actual goal description, not just the first or most popular product. Prefer picking the most reasonably-relevant product over declining - a real product photo makes a campaign more effective than a generic one even when the connection isn\'t hyper-literal. Only decline with null when the goal is genuinely unrelated to everything in the catalogue. Respond with ONLY a JSON object: {"bestProductName": "string" | null}',
    prompt: `Campaign goal: ${goalDescription}\n\nReal available products:\n${products
      .map((p) => `- ${p.name}${p.category ? ` (${p.category})` : ''}${p.usp ? `: ${p.usp}` : ''}${p.targetAudience ? ` - for ${p.targetAudience}` : ''}`)
      .join('\n')}`,
    maxTokens,
  });
  const parsed = parseAiJson(raw) || {};
  if (!Object.keys(parsed).length) {
    throw new Error(`Response could not be parsed as JSON (raw: ${raw.slice(0, 200)})`);
  }
  const normalize = (s) => (typeof s === 'string' ? s.trim().toLowerCase() : '');
  const matchedProduct = products.find((p) => normalize(p.name) === normalize(parsed.bestProductName));
  if (parsed.bestProductName != null && !matchedProduct) {
    throw new Error(`AI named a product that doesn't match any real product in the catalogue: "${parsed.bestProductName}"`);
  }
  return matchedProduct?.name || null;
};

const resolveBestProductForCampaign = async (organizationId, goalDescription) => {
  const products = await Product.findAll({
    where: { organizationId },
    attributes: ['name', 'category', 'usp', 'targetAudience', 'images'],
  }).then((rows) => rows.filter((p) => p.images?.length > 0));
  if (!products.length) return null;
  // Same reasoning as Content Batch Generator's identical fix - with
  // exactly one real candidate there's no genuine decision to make, and
  // asking anyway only risks the AI declining with "none genuinely
  // relate" even when a single-product business would reasonably want
  // that product featured regardless of how directly the campaign goal
  // happens to mention it.
  if (products.length === 1) return products[0].name;

  const baseMaxTokens = 300 + products.length * 100;
  try {
    return await requestCampaignProductMatch(goalDescription, products, baseMaxTokens);
  } catch (firstErr) {
    console.error('[campaignBuilder] product auto-select failed on first attempt, retrying with a larger token budget:', firstErr.message);
    try {
      return await requestCampaignProductMatch(goalDescription, products, baseMaxTokens * 2);
    } catch (secondErr) {
      console.error('[campaignBuilder] product auto-select failed again on retry - falling back to keyword matching:', secondErr.message);
      return keywordFallbackProductMatchForCampaign(goalDescription, products);
    }
  }
};

const generateCreativesForCampaign = async (organizationId, userId, { goalDescription, productName }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const resolvedProductName = productName || (await resolveBestProductForCampaign(organizationId, goalDescription));
  if (!resolvedProductName) {
    throw new AppError(
      'Generating fresh creatives needs a real product with photos - select one, add photos to a product, or use an existing creative from Creative Studio instead.',
      400,
      'VALIDATION_ERROR'
    );
  }

  const candidates = await generateCreative(organizationId, userId, {
    creativeType: 'ad_creative',
    prompt: `An ad creative for the campaign goal: ${goalDescription}.`,
    productName: resolvedProductName,
  });
  const completed = candidates.filter((c) => c.status === 'completed');
  if (completed.length === 0) {
    throw new AppError('Could not generate any fresh creatives right now. Please try again, or use an existing one from Creative Studio.', 502, 'AI_PROVIDER_ERROR');
  }
  return completed;
};
const generateDraft = async (organizationId, userId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const adAccount = await MetaAdAccount.findOne({ where: { id: data.adAccountId, organizationId, status: 'connected' } });
  if (!adAccount) throw new AppError('Ad account not found or not connected.', 404, 'NOT_FOUND');

  let plan = null;
  if (data.campaignPlanId) {
    plan = await CampaignPlan.findOne({ where: { id: data.campaignPlanId, organizationId } });
  }

  // The actual one-click improvement: when requested, generate real,
  // fresh creatives for this specific campaign goal BEFORE gathering the
  // asset pool, so a person with nothing pre-made in Creative Studio
  // still gets a complete campaign in one action, not an error telling
  // them to go make something first.
  if (data.generateFreshCreatives) {
    await generateCreativesForCampaign(organizationId, userId, {
      goalDescription: data.goalDescription,
      productName: data.productName,
    });
  }

  const [creatives, carousels, videos, businessContext, dnaContext] = await Promise.all([
    Creative.findAll({ where: { organizationId, status: 'completed' }, limit: 15, order: [['createdAt', 'DESC']] }),
    Carousel.findAll({ where: { organizationId, status: 'completed' }, limit: 15, order: [['createdAt', 'DESC']] }),
    Video.findAll({ where: { organizationId, status: 'completed' }, limit: 15, order: [['createdAt', 'DESC']] }),
    buildContext(organizationId),
    getLatestDnaContext(organizationId).catch(() => null),
  ]);

  const assetList = [
    ...creatives.map((c) => `- creative #${c.id}: ${c.prompt?.slice(0, 80) || c.creativeType}`),
    ...carousels.map((c) => `- carousel #${c.id}: ${c.topic || c.coverHeadline}`),
    ...videos.map((v) => `- video #${v.id}: ${v.topic || 'untitled video'}`),
  ];
  if (assetList.length === 0) {
    throw new AppError(
      'No completed creative assets found. Generate one in Creative Studio first, or pass generateFreshCreatives with a real product to have this generate new ones as part of building the campaign.',
      400,
      'VALIDATION_ERROR'
    );
  }

  const promptParts = [
    `Business context:\n${formatContextAsText(businessContext)}\n`,
    `Budget: ${data.budgetAmount} ${adAccount.currency}`,
    `Goal: "${data.goalDescription}"`,
    `\nExisting, real, already-generated creative assets you MUST choose from:\n${assetList.join('\n')}`,
  ];
  if (plan) {
    promptParts.push(
      `\nA prior strategic plan for this budget/goal recommended:\nObjective: ${plan.recommendedObjective}\nStructure: ${plan.campaignStructure}\nAudiences: ${JSON.stringify(plan.audienceRecommendations)}\nCreative strategy: ${plan.creativeStrategy}`
    );
  }
  if (dnaContext) {
    promptParts.push(`\n${dnaContext}`);
  }

  let raw;
  try {
    raw = await aiProvider.generateText({ system: SYSTEM_PROMPT, prompt: promptParts.join('\n'), maxTokens: 3000 });
  } catch (err) {
    console.error('[campaignBuilder] AI call failed:', err.message);
    throw new AppError('Could not generate a campaign draft right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed?.objective || !VALID_OBJECTIVES.includes(parsed.objective) || !Array.isArray(parsed.adSets) || parsed.adSets.length === 0) {
    console.error('[campaignBuilder] invalid AI response shape:', raw);
    throw new AppError('Could not generate a valid campaign draft. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  // Validate every referenced creative asset ID is real and actually
  // belongs to this org, before persisting anything.
  const validAssetIds = {
    creative: new Set(creatives.map((c) => c.id)),
    carousel: new Set(carousels.map((c) => c.id)),
    video: new Set(videos.map((v) => v.id)),
  };
  for (const adSet of parsed.adSets) {
    const source = adSet.ad?.creativeSourceType;
    const sourceId = adSet.ad?.creativeSourceId;
    if (!source || !validAssetIds[source]?.has(sourceId)) {
      throw new AppError(
        'The AI referenced a creative asset that does not exist. Please try again.',
        502,
        'AI_PARSE_ERROR'
      );
    }
    if (!VALID_CTA_TYPES.includes(adSet.ad?.ctaType)) {
      throw new AppError('The AI returned an invalid call-to-action type. Please try again.', 502, 'AI_PARSE_ERROR');
    }
  }

  const draft = await CampaignDraft.create({
    organizationId,
    adAccountId: adAccount.id,
    campaignPlanId: plan?.id || null,
    createdByUserId: userId,
    name: parsed.name,
    objective: parsed.objective,
    currency: adAccount.currency,
    status: 'draft',
  });

  for (const adSetData of parsed.adSets) {
    const adSet = await CampaignDraftAdSet.create({
      campaignDraftId: draft.id,
      name: adSetData.name,
      dailyBudget: adSetData.dailyBudget,
      targeting: adSetData.targeting,
      optimizationGoal: adSetData.optimizationGoal,
      billingEvent: adSetData.billingEvent,
    });
    await CampaignDraftAd.create({
      campaignDraftAdSetId: adSet.id,
      name: adSetData.ad.name,
      headline: adSetData.ad.headline,
      primaryText: adSetData.ad.primaryText,
      description: adSetData.ad.description,
      ctaType: adSetData.ad.ctaType,
      creativeSourceType: adSetData.ad.creativeSourceType,
      creativeSourceId: adSetData.ad.creativeSourceId,
    });
  }

  return getDraft(organizationId, userId, draft.id);
};

const withFullDraft = {
  include: [
    { model: MetaAdAccount, as: 'adAccount' },
    { model: CampaignDraftAdSet, as: 'adSets', include: [{ model: CampaignDraftAd, as: 'ads' }] },
  ],
};

// Attaches each ad's real, resolved creative image URL to the response -
// reuses the same lookup approval-time creation uses, so the review UI
// can show what will actually be used, not just an opaque ID.
const withResolvedCreativeImages = async (draft) => {
  const plain = draft.toJSON();
  for (const adSet of plain.adSets) {
    for (const ad of adSet.ads) {
      ad.creativeImageUrl = await getSourceImageUrl(draft.organizationId, ad.creativeSourceType, ad.creativeSourceId);
    }
  }
  return plain;
};

const listDrafts = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const drafts = await CampaignDraft.findAll({ where: { organizationId }, order: [['createdAt', 'DESC']], ...withFullDraft });
  return Promise.all(drafts.map(withResolvedCreativeImages));
};

const getDraft = async (organizationId, userId, draftId) => {
  await assertMembership(organizationId, userId);
  const draft = await CampaignDraft.findOne({ where: { id: draftId, organizationId }, ...withFullDraft });
  if (!draft) throw new AppError('Campaign draft not found.', 404, 'NOT_FOUND');
  return withResolvedCreativeImages(draft);
};

// Editing is deliberately scoped to budget + targeting only, and only
// while the draft hasn't been approved yet - once approval starts real
// Meta object creation, the draft is locked.
const updateAdSet = async (organizationId, userId, adSetId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const adSet = await CampaignDraftAdSet.findOne({
    where: { id: adSetId },
    include: [{ model: CampaignDraft, as: 'campaignDraft', where: { organizationId } }],
  });
  if (!adSet) throw new AppError('Ad set not found.', 404, 'NOT_FOUND');
  if (adSet.campaignDraft.status !== 'draft') {
    throw new AppError('This campaign has already been approved and can no longer be edited.', 400, 'VALIDATION_ERROR');
  }
  const updates = {};
  if (data.dailyBudget != null) updates.dailyBudget = data.dailyBudget;
  if (data.targeting != null) updates.targeting = data.targeting;
  await adSet.update(updates);
  return adSet;
};

// Lets a person pick a different real creative for a draft ad before
// approval - the actual "select which creative to use" capability. Only
// allowed while the draft is unapproved, matching updateAdSet's own
// locking rule, and only ever pointing at a real, validated asset the
// organization actually owns - never trusting a client-supplied ID blindly.
const VALID_SOURCE_TYPES = ['creative', 'carousel', 'video'];
const updateDraftAdCreative = async (organizationId, userId, adId, { creativeSourceType, creativeSourceId }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  if (!VALID_SOURCE_TYPES.includes(creativeSourceType)) {
    throw new AppError('Invalid creative source type.', 400, 'VALIDATION_ERROR');
  }

  const ad = await CampaignDraftAd.findOne({
    where: { id: adId },
    include: [{ model: CampaignDraftAdSet, as: 'adSet', include: [{ model: CampaignDraft, as: 'campaignDraft', where: { organizationId } }] }],
  });
  if (!ad) throw new AppError('Ad not found.', 404, 'NOT_FOUND');
  if (ad.adSet.campaignDraft.status !== 'draft') {
    throw new AppError('This campaign has already been approved and can no longer be edited.', 400, 'VALIDATION_ERROR');
  }

  const Model = { creative: Creative, carousel: Carousel, video: Video }[creativeSourceType];
  const asset = await Model.findOne({ where: { id: creativeSourceId, organizationId, status: 'completed' } });
  if (!asset) throw new AppError('That creative asset was not found.', 404, 'NOT_FOUND');

  await ad.update({ creativeSourceType, creativeSourceId });
  return ad;
};

const rejectDraft = async (organizationId, userId, draftId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const draft = await CampaignDraft.findOne({ where: { id: draftId, organizationId } });
  if (!draft) throw new AppError('Campaign draft not found.', 404, 'NOT_FOUND');
  if (draft.status !== 'draft') throw new AppError('Only a draft awaiting approval can be rejected.', 400, 'VALIDATION_ERROR');
  await draft.update({ status: 'rejected' });
  return draft;
};

const getSourceImageUrl = async (organizationId, sourceType, sourceId) => {
  if (sourceType === 'creative') {
    const c = await Creative.findOne({ where: { id: sourceId, organizationId } });
    return c?.imageUrl;
  }
  if (sourceType === 'carousel') {
    const c = await Carousel.findOne({ where: { id: sourceId, organizationId } });
    return c?.coverImageUrl;
  }
  if (sourceType === 'video') {
    // Ads require an image or video asset Meta can ingest directly - a
    // generated video's hosted URL isn't guaranteed to be ingestible as
    // an image-based creative the same way, so video-sourced ads are not
    // yet supported for real creation (still selectable at draft time,
    // but approval will fail clearly rather than silently create a
    // broken ad).
    return null;
  }
  return null;
};

// THE critical safety gate. Requires owner-level access given the real
// financial stakes. Every object created here is explicitly forced to
// PAUSED status - approval creates real objects on Meta, but a separate,
// distinct action is still required to actually start spending money.
const approveDraft = async (organizationId, userId, draftId) => {
  await assertMembership(organizationId, userId, ['owner']);
  // Deliberately NOT using getDraft() here - it exists to shape data for
  // display (resolving each ad's creative into a plain, toJSON'd object
  // with a computed image URL), which strips away everything that makes
  // this a live, writable Sequelize instance. Every .update() call below
  // - on the draft itself, each ad set, and each ad - needs a real
  // instance to write through.
  const draft = await CampaignDraft.findOne({ where: { id: draftId, organizationId }, ...withFullDraft });
  if (!draft) throw new AppError('Campaign draft not found.', 404, 'NOT_FOUND');
  if (draft.status !== 'draft') {
    throw new AppError('This campaign has already been processed.', 400, 'VALIDATION_ERROR');
  }

  const account = await MetaAdAccount.unscoped().findByPk(draft.adAccountId);
  const accessToken = decrypt(account.accessToken);

  const page = await SocialAccount.unscoped().findOne({
    where: { organizationId, platform: 'facebook', status: 'connected' },
  });
  if (!page) {
    throw new AppError(
      'No connected Facebook Page found - a Page is required to create ad creatives. Connect one under Social Accounts first.',
      400,
      'VALIDATION_ERROR'
    );
  }
  const organization = await Organization.findByPk(organizationId);

  try {
    // 1. Campaign - PAUSED
    const campaignResponse = await axios.post(`${MARKETING_BASE}/${account.metaAdAccountId}/campaigns`, null, {
      params: {
        name: draft.name,
        objective: draft.objective,
        status: 'PAUSED',
        special_ad_categories: JSON.stringify([]),
        // Required whenever the campaign has no campaign-level budget of
        // its own - this draft structure gives each ad set its own
        // independent daily_budget (set below), not a shared pool, so
        // budget sharing between ad sets is correctly off.
        is_adset_budget_sharing_enabled: false,
        access_token: accessToken,
      },
    });
    const metaCampaignId = campaignResponse.data.id;
    await draft.update({ metaCampaignId });

    for (const adSet of draft.adSets) {
      // 2. Ad set - PAUSED
      // Required whenever the optimization goal needs to know what's
      // being promoted. LINK_CLICKS and REACH (what this app's planner
      // most commonly generates) resolve this against the connected
      // Page. OFFSITE_CONVERSIONS genuinely needs a Meta Pixel as its promoted
      // object, not a Page - fetches the ad account's real, connected
      // pixels and uses the first one found. If none exist, this fails
      // with a clear, actionable error rather than Meta's generic
      // "select a promoted object" message, or silently sending the
      // wrong kind of object (a Page) for a pixel-based goal.
      let promotedObject = { page_id: page.platformAccountId };
      if (adSet.optimizationGoal === 'OFFSITE_CONVERSIONS') {
        const pixelsResponse = await axios.get(`${MARKETING_BASE}/${account.metaAdAccountId}/adspixels`, {
          params: { fields: 'id,name', access_token: accessToken },
        });
        const pixel = pixelsResponse.data.data?.[0];
        if (!pixel) {
          throw new AppError(
            'This campaign is set to optimize for website conversions, but no Meta Pixel is connected to this ad account. Set up a Pixel in Meta Events Manager first, or regenerate this draft with a different goal (e.g. link clicks).',
            400,
            'VALIDATION_ERROR'
          );
        }
        promotedObject = { pixel_id: pixel.id, custom_event_type: 'PURCHASE' };
      }

      const adSetResponse = await axios.post(`${MARKETING_BASE}/${account.metaAdAccountId}/adsets`, null, {
        params: {
          name: adSet.name,
          campaign_id: metaCampaignId,
          daily_budget: Math.round(Number(adSet.dailyBudget) * 100), // real currency -> smallest unit
          targeting: JSON.stringify(adSet.targeting),
          optimization_goal: adSet.optimizationGoal,
          billing_event: adSet.billingEvent,
          // Required whenever no bid amount or bid constraints are
          // supplied - LOWEST_COST_WITHOUT_CAP ("Highest Volume" in Ads
          // Manager) lets Meta auto-optimize bidding within the budget
          // above, with no manual bid cap or ROAS floor needed.
          bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
          promoted_object: JSON.stringify(promotedObject),
          status: 'PAUSED',
          access_token: accessToken,
        },
      });
      const metaAdSetId = adSetResponse.data.id;
      await adSet.update({ metaAdSetId });

      for (const ad of adSet.ads) {
        const imageUrl = await getSourceImageUrl(organizationId, ad.creativeSourceType, ad.creativeSourceId);
        if (!imageUrl) {
          throw new AppError(
            `Ad "${ad.name}" references a video creative, which isn't supported for real ad creation yet - pick an image or carousel-based draft instead.`,
            400,
            'VALIDATION_ERROR'
          );
        }

        // 3. Ad creative - references the existing, already-hosted image
        const creativeResponse = await axios.post(`${MARKETING_BASE}/${account.metaAdAccountId}/adcreatives`, null, {
          params: {
            name: `${ad.name} - creative`,
            object_story_spec: JSON.stringify({
              page_id: page.platformAccountId,
              link_data: {
                message: ad.primaryText,
                link: organization.website || 'https://example.com',
                caption: ad.headline,
                picture: imageUrl,
                call_to_action: { type: ad.ctaType },
              },
            }),
            access_token: accessToken,
          },
        });
        const metaCreativeId = creativeResponse.data.id;

        // 4. Ad - PAUSED
        const adResponse = await axios.post(`${MARKETING_BASE}/${account.metaAdAccountId}/ads`, null, {
          params: {
            name: ad.name,
            adset_id: metaAdSetId,
            creative: JSON.stringify({ creative_id: metaCreativeId }),
            status: 'PAUSED',
            access_token: accessToken,
          },
        });
        await ad.update({ metaCreativeId, metaAdId: adResponse.data.id });
      }
    }

    await draft.update({ status: 'created', approvedByUserId: userId, approvedAt: new Date() });
    return getDraft(organizationId, userId, draftId);
  } catch (err) {
    const message = err.response?.data?.error?.message || err.message || 'Unknown error';
    console.error('[campaignBuilder] approval/creation failed:', err.response?.data || err.message);
    // Whatever WAS successfully created (e.g. the campaign, before an ad
    // set failed) keeps its real Meta ID on the relevant row - nothing is
    // silently lost, so the person can see exactly how far it got and
    // fix it manually in Meta Ads Manager if needed.
    await draft.update({ status: 'failed', errorMessage: message });
    throw new AppError(`Campaign creation failed partway through: ${message}. Check Meta Ads Manager for what was created.`, 502, 'CAMPAIGN_CREATE_ERROR');
  }
};

// For the review UI's "pick a different creative" control - every real,
// completed asset the organization has, across all three types.
const listAvailableCreatives = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const [creatives, carousels, videos] = await Promise.all([
    Creative.findAll({ where: { organizationId, status: 'completed' }, order: [['createdAt', 'DESC']] }),
    Carousel.findAll({ where: { organizationId, status: 'completed' }, order: [['createdAt', 'DESC']] }),
    Video.findAll({ where: { organizationId, status: 'completed' }, order: [['createdAt', 'DESC']] }),
  ]);
  return {
    creatives: creatives.map((c) => ({ id: c.id, sourceType: 'creative', imageUrl: c.imageUrl, label: c.prompt?.slice(0, 60) })),
    carousels: carousels.map((c) => ({ id: c.id, sourceType: 'carousel', imageUrl: c.coverImageUrl, label: c.topic || c.coverHeadline })),
    videos: videos.map((v) => ({ id: v.id, sourceType: 'video', videoUrl: v.videoUrl, label: v.topic || 'Untitled video' })),
  };
};

module.exports = {
  generateDraft,
  generateCreativesForCampaign,
  listDrafts,
  getDraft,
  updateAdSet,
  updateDraftAdCreative,
  listAvailableCreatives,
  rejectDraft,
  approveDraft,
  VALID_OBJECTIVES,
  VALID_CTA_TYPES,
};
