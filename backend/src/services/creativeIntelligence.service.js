const { Op } = require('sequelize');
const {
  CampaignDraftAd,
  CampaignDraftAdSet,
  CampaignDraft,
  CreativeAnalysis,
  MetaAd,
  MetaAdInsight,
  Creative,
  Carousel,
  Video,
} = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const SYSTEM_PROMPT = `You are a creative analyst tagging an advertisement with structured attributes for performance analysis later. Given the ad's real copy, its creative source, and the business's real context, extract exactly these attributes:

- hook: which hook angle this ad leads with (e.g. "curiosity", "pain point", "social proof", "fear", "desire", "problem/solution", "educational")
- format: the creative format (e.g. "single image", "carousel", "video")
- visual: a short, concrete description of what the visual actually shows
- product: which product or offering this ad is about
- audience: who this ad is clearly speaking to
- message: the core one-line message/promise of the ad
- ctaCategory: the category of call-to-action (e.g. "purchase", "learn more", "sign up")
- lengthCategory: "short" (a quick, punchy ad), "medium", or "long" (detailed/story-driven) based on the copy length
- emotion: the dominant emotional tone (e.g. "urgency", "trust", "excitement", "curiosity", "reassurance")
- funnelStage: "awareness", "consideration", or "conversion" based on what the ad is actually asking the viewer to do

Respond with ONLY a JSON object matching exactly this shape:
{"hook": "string", "format": "string", "visual": "string", "product": "string", "audience": "string", "message": "string", "ctaCategory": "string", "lengthCategory": "string", "emotion": "string", "funnelStage": "string"}`;

const getCreativeDescription = async (organizationId, sourceType, sourceId) => {
  if (sourceType === 'creative') {
    const c = await Creative.findOne({ where: { id: sourceId, organizationId } });
    return c ? { format: 'single image', description: c.prompt } : null;
  }
  if (sourceType === 'carousel') {
    const c = await Carousel.findOne({ where: { id: sourceId, organizationId } });
    return c ? { format: 'carousel', description: c.topic || c.coverHeadline } : null;
  }
  if (sourceType === 'video') {
    const v = await Video.findOne({ where: { id: sourceId, organizationId } });
    return v ? { format: 'video', description: v.topic } : null;
  }
  return null;
};

// Analyzes one real, created ad - tags it with the full Step 35 attribute
// set, grounded in the ad's actual copy and creative, not generic
// guessing. Re-analyzing an already-analyzed ad overwrites the previous
// tags rather than erroring, since the ad's own content can change.
const analyzeAd = async (organizationId, userId, campaignDraftAdId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const ad = await CampaignDraftAd.findOne({
    where: { id: campaignDraftAdId },
    include: [{ model: CampaignDraftAdSet, as: 'adSet', include: [{ model: CampaignDraft, as: 'campaignDraft', where: { organizationId } }] }],
  });
  if (!ad) throw new AppError('Ad not found.', 404, 'NOT_FOUND');

  const creativeInfo = await getCreativeDescription(organizationId, ad.creativeSourceType, ad.creativeSourceId);
  const businessContext = await buildContext(organizationId);

  const promptParts = [
    `Business context:\n${formatContextAsText(businessContext)}\n`,
    `Ad headline: ${ad.headline || '(none)'}`,
    `Ad primary text: ${ad.primaryText || '(none)'}`,
    `Ad description: ${ad.description || '(none)'}`,
    `CTA: ${ad.ctaType || '(none)'}`,
    `Known hook type (if this ad came from creative testing): ${ad.hookType || '(not specified)'}`,
    creativeInfo ? `Creative format: ${creativeInfo.format}\nCreative content: ${creativeInfo.description}` : 'Creative: not found',
  ];

  let raw;
  try {
    raw = await aiProvider.generateText({ json: true, system: SYSTEM_PROMPT, prompt: promptParts.join('\n'), maxTokens: 800 });
  } catch (err) {
    console.error('[creativeIntelligence] AI call failed:', err.message);
    throw new AppError('Could not analyze this creative right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed?.hook) {
    throw new AppError('Could not generate a valid creative analysis. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  const [analysis] = await CreativeAnalysis.findOrCreate({
    where: { campaignDraftAdId: ad.id },
    defaults: { organizationId, campaignDraftAdId: ad.id, analyzedAt: new Date() },
  });
  await analysis.update({
    hook: parsed.hook,
    format: parsed.format,
    visual: parsed.visual,
    product: parsed.product,
    audience: parsed.audience,
    message: parsed.message,
    ctaCategory: parsed.ctaCategory,
    lengthCategory: parsed.lengthCategory,
    emotion: parsed.emotion,
    funnelStage: parsed.funnelStage,
    analyzedAt: new Date(),
  });
  return analysis;
};

// Analyzes every real, created ad that hasn't been analyzed yet -
// "every creative gets analyzed" from the roadmap, without requiring a
// person to manually trigger each one individually.
const analyzeAllUnanalyzed = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const analyzedIds = (await CreativeAnalysis.findAll({ where: { organizationId }, attributes: ['campaignDraftAdId'] })).map(
    (a) => a.campaignDraftAdId
  );

  const unanalyzedAds = await CampaignDraftAd.findAll({
    where: { id: { [Op.notIn]: analyzedIds.length ? analyzedIds : [0] }, metaAdId: { [Op.ne]: null } },
    include: [{ model: CampaignDraftAdSet, as: 'adSet', include: [{ model: CampaignDraft, as: 'campaignDraft', where: { organizationId } }] }],
  });

  let analyzed = 0;
  for (const ad of unanalyzedAds) {
    try {
      await analyzeAd(organizationId, userId, ad.id);
      analyzed++;
    } catch (err) {
      console.error(`[creativeIntelligence] failed to analyze ad ${ad.id}:`, err.message);
    }
  }
  return { analyzedCount: analyzed, totalCandidates: unanalyzedAds.length };
};

// The actual "connect attributes to performance" deliverable - joins
// each analysis to its real ad-level performance data via the shared
// metaAdId (string match between the draft-side and synced-side ad
// records, since Step 33 and Step 30 built these independently).
const getPerformanceReport = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);

  const analyses = await CreativeAnalysis.findAll({
    where: { organizationId },
    include: [
      {
        model: CampaignDraftAd,
        as: 'ad',
        include: [{ model: CampaignDraftAdSet, as: 'adSet', include: [{ model: CampaignDraft, as: 'campaignDraft' }] }],
      },
    ],
    order: [['analyzedAt', 'DESC']],
  });

  const rows = [];
  for (const analysis of analyses) {
    const draftAd = analysis.ad;
    let performance = null;
    if (draftAd?.metaAdId) {
      const realAd = await MetaAd.findOne({ where: { metaAdId: draftAd.metaAdId } });
      if (realAd) {
        const latestInsight = await MetaAdInsight.findOne({ where: { adId: realAd.id }, order: [['syncedAt', 'DESC']] });
        if (latestInsight) {
          const roas = latestInsight.revenue && latestInsight.spend > 0 ? Number(latestInsight.revenue) / Number(latestInsight.spend) : null;
          performance = {
            spend: latestInsight.spend,
            ctr: latestInsight.ctr,
            cpc: latestInsight.cpc,
            conversions: latestInsight.conversions,
            revenue: latestInsight.revenue,
            roas,
          };
        }
      }
    }

    rows.push({
      campaignDraftAdId: draftAd?.id,
      adName: draftAd?.name,
      campaignName: draftAd?.adSet?.campaignDraft?.name,
      attributes: {
        hook: analysis.hook,
        format: analysis.format,
        visual: analysis.visual,
        product: analysis.product,
        audience: analysis.audience,
        message: analysis.message,
        ctaCategory: analysis.ctaCategory,
        lengthCategory: analysis.lengthCategory,
        emotion: analysis.emotion,
        funnelStage: analysis.funnelStage,
        // Declared at generation, not classified after the fact - exact,
        // from controlled vocabularies, so they group cleanly. placement
        // belongs to the ad SET the ad runs in, so it's read from there.
        angle: draftAd?.angle || null,
        offer: draftAd?.offer || null,
        placement: draftAd?.adSet?.placement || null,
      },
      performance,
    });
  }

  return rows;
};

module.exports = { analyzeAd, analyzeAllUnanalyzed, getPerformanceReport };
