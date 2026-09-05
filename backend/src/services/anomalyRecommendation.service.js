const { CampaignAnomaly, MetaCampaign, MetaAdSet, MetaAd, MetaAdInsight, CreativeAnalysis, CampaignDraftAd } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { getLatestDnaContext } = require('./creativeDna.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const VALID_ACTIONS = [
  'replace_creative',
  'pause_ad',
  'increase_budget',
  'decrease_budget',
  'shift_budget',
  'refresh_creative',
  'investigate_tracking',
  'no_action_needed',
];
// Anomaly types where naming a specific underperforming ad genuinely
// makes sense - matching the roadmap's own "replacing Creative #14"
// example, rather than generic advice for anomaly types where there
// isn't really one specific creative at fault (e.g. budget pacing).
const CREATIVE_RELEVANT_TYPES = ['ctr_drop', 'creative_fatigue', 'cpa_spike', 'conversion_drop'];

const SYSTEM_PROMPT = `You are a Meta Ads optimization advisor. Given a real, already-detected anomaly with its real supporting numbers, and (where relevant) the specific worst-performing ad in that campaign and this business's own proven Creative DNA patterns, write ONE clear, specific, actionable recommendation - the way a sharp media buyer would flag it, not vague generic advice.

If a specific underperforming ad is given, name it directly in your recommendation (matching a style like "We recommend replacing Creative 'X'"). If Creative DNA patterns are given, ground your suggestion for what a replacement should look like in those real, proven patterns rather than generic creative advice.

You MUST choose "recommendedAction" from EXACTLY these values: ${VALID_ACTIONS.join(', ')}

Respond with ONLY a JSON object:
{"recommendationText": "string - one or two sentences, specific and actionable", "recommendedAction": "<one of the values above>"}`;

// Finds the real, specific worst-performing ad in a campaign (by ROAS,
// falling back to CTR) - this is what lets a recommendation name an
// actual ad rather than give generic advice.
const findWorstPerformingAd = async (campaignId) => {
  const adSets = await MetaAdSet.findAll({ where: { campaignId } });
  const adSetIds = adSets.map((as) => as.id);
  if (adSetIds.length === 0) return null;

  const ads = await MetaAd.findAll({ where: { adSetId: adSetIds } });
  let worst = null;
  let worstScore = null;

  for (const ad of ads) {
    const insight = await MetaAdInsight.findOne({ where: { adId: ad.id }, order: [['syncedAt', 'DESC']] });
    if (!insight) continue;
    const score = insight.revenue && insight.spend > 0 ? Number(insight.revenue) / Number(insight.spend) : Number(insight.ctr || 0);
    if (worstScore === null || score < worstScore) {
      worstScore = score;
      worst = ad;
    }
  }
  return worst;
};

// Generates one grounded recommendation for a real, already-detected
// anomaly. Deliberately lets the AI choose the action type itself from
// the valid set (validated before persisting) rather than a rigid
// type->action lookup table, since the right response genuinely depends
// on the specific numbers, not just the anomaly category.
// The actual generation logic, taking a real anomaly row directly - no
// membership check, usable by both the public per-anomaly function below
// and the system-level scheduler.
const generateRecommendationInternal = async (anomaly) => {
  const campaign = anomaly.campaign || (await MetaCampaign.findByPk(anomaly.campaignId));
  let worstAd = null;
  let worstAdCreativeInfo = null;
  if (CREATIVE_RELEVANT_TYPES.includes(anomaly.type)) {
    worstAd = await findWorstPerformingAd(anomaly.campaignId);
    if (worstAd) {
      const draftAd = await CampaignDraftAd.findOne({ where: { metaAdId: worstAd.metaAdId } });
      if (draftAd) {
        const analysis = await CreativeAnalysis.findOne({ where: { campaignDraftAdId: draftAd.id } });
        worstAdCreativeInfo = analysis
          ? `hook: ${analysis.hook}, format: ${analysis.format}, emotion: ${analysis.emotion}`
          : null;
      }
    }
  }

  const dnaContext = CREATIVE_RELEVANT_TYPES.includes(anomaly.type) ? await getLatestDnaContext(anomaly.organizationId).catch(() => null) : null;

  const promptParts = [
    `Anomaly type: ${anomaly.type}`,
    `Campaign: ${campaign.name}`,
    `Real detection details: ${anomaly.explanation}`,
    `Supporting numbers: ${JSON.stringify(anomaly.supportingData)}`,
  ];
  if (worstAd) {
    promptParts.push(`\nSpecific worst-performing ad in this campaign: "${worstAd.name}"${worstAdCreativeInfo ? ` (${worstAdCreativeInfo})` : ''}`);
  }
  if (dnaContext) {
    promptParts.push(`\n${dnaContext}`);
  }

  let raw;
  try {
    raw = await aiProvider.generateText({ system: SYSTEM_PROMPT, prompt: promptParts.join('\n'), maxTokens: 400 });
  } catch (err) {
    console.error('[anomalyRecommendation] AI call failed:', err.message);
    throw new AppError('Could not generate a recommendation right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed?.recommendationText || !VALID_ACTIONS.includes(parsed.recommendedAction)) {
    console.error('[anomalyRecommendation] invalid AI response:', raw);
    throw new AppError('Could not generate a valid recommendation. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  await anomaly.update({
    recommendationText: parsed.recommendationText,
    recommendedAction: parsed.recommendedAction,
    targetAdId: worstAd?.id || null,
    recommendationGeneratedAt: new Date(),
  });
  return anomaly;
};

// Public, user-facing version - checks membership, looks up the real
// anomaly, then delegates to the internal core above.
const generateRecommendation = async (organizationId, userId, anomalyId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const anomaly = await CampaignAnomaly.findOne({
    where: { id: anomalyId, organizationId },
    include: [{ model: MetaCampaign, as: 'campaign' }],
  });
  if (!anomaly) throw new AppError('Anomaly not found.', 404, 'NOT_FOUND');
  return generateRecommendationInternal(anomaly);
};

// Generates recommendations for every active anomaly that doesn't have
// one yet - so recommendations appear automatically after detection
// finds something new, without requiring a manual trigger per anomaly.
const generateMissingRecommendations = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const anomalies = await CampaignAnomaly.findAll({
    where: { organizationId, status: 'active', recommendationText: null },
    include: [{ model: MetaCampaign, as: 'campaign' }],
  });
  let generated = 0;
  for (const anomaly of anomalies) {
    try {
      await generateRecommendationInternal(anomaly);
      generated++;
    } catch (err) {
      console.error(`[anomalyRecommendation] failed for anomaly ${anomaly.id}:`, err.message);
    }
  }
  return { generated, totalCandidates: anomalies.length };
};

// Genuinely system-level - no organization or user scoping, for the
// scheduler to call after each detection run across the entire system.
const generateMissingRecommendationsForAll = async () => {
  const anomalies = await CampaignAnomaly.findAll({
    where: { status: 'active', recommendationText: null },
    include: [{ model: MetaCampaign, as: 'campaign' }],
  });
  let generated = 0;
  for (const anomaly of anomalies) {
    try {
      await generateRecommendationInternal(anomaly);
      generated++;
    } catch (err) {
      console.error(`[anomalyRecommendation] scheduled generation failed for anomaly ${anomaly.id}:`, err.message);
    }
  }
  return { generated, totalCandidates: anomalies.length };
};

module.exports = {
  generateRecommendation,
  generateMissingRecommendations,
  generateMissingRecommendationsForAll,
  findWorstPerformingAd,
  VALID_ACTIONS,
};
