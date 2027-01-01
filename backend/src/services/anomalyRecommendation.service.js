const aiLog = require('../utils/aiLog.util');
const { runAs } = require('../utils/requestContext.util');
const { Op } = require('sequelize');
const {
  CampaignAnomaly,
  MetaCampaign,
  MetaAdSet,
  MetaAd,
  MetaAdInsight,
  GoogleCampaign,
  GoogleAdGroup,
  GoogleAd,
  GoogleAdInsight,
  CreativeAnalysis,
  CampaignDraftAd,
} = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { getGuidanceText } = require('./learning.service');
const optimizationReview = require('./optimizationReview.service');
const { buildRecommendationDetail } = require('./recommendationEvidence.service');
const { CampaignOptimizationReview } = require('../models');
const gates = require('./optimizationGate.service');
const { evaluateCampaign } = require('./anomalyDetection.service');
const { RECOMMENDATION_TO_ACTION } = require('./optimization.service');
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

const SYSTEM_PROMPT = `You are an ads optimization advisor. Given a real, already-detected anomaly with its real supporting numbers, and (where relevant) the specific worst-performing ad in that campaign and this business's own proven Creative DNA patterns, write ONE clear, specific, actionable recommendation - the way a sharp media buyer would flag it, not vague generic advice.

DOING NOTHING IS A VALID, OFTEN CORRECT ANSWER. A good media buyer does not change a campaign just because a number moved. Choose "no_action_needed" when the numbers do not justify a change: the sample is small, the move is within ordinary day-to-day variation, or the campaign is still in its learning phase. Do not invent a change to look useful. When you choose it, say plainly in "recommendationText" why leaving it alone is right.

If a specific underperforming ad is given, name it directly in your recommendation (matching a style like "We recommend replacing Creative 'X'"). If Creative DNA patterns are given, ground your suggestion for what a replacement should look like in those real, proven patterns rather than generic creative advice.

You MUST choose "recommendedAction" from EXACTLY these values: ${VALID_ACTIONS.join(', ')}

"reason" is one or two sentences on WHY this action (or no action) fits these numbers. Use ONLY the numbers you were given; never cite a figure that was not provided.

Respond with ONLY a JSON object:
{"recommendationText": "string - one or two sentences, specific and actionable", "recommendedAction": "<one of the values above>", "reason": "string - why, based only on the given numbers"}`;

// Finds the real, specific worst-performing ad in a Meta campaign (by
// ROAS, falling back to CTR).
const findWorstPerformingMetaAd = async (campaignId) => {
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

// Google equivalent - a campaign's ad groups can each contain ads;
// "worst" is scored the same way (ROAS, falling back to CTR) using
// GoogleAdInsight, which is tracked at the campaign level (Google
// doesn't sync per-ad insights the way Meta does), so every ad in the
// campaign shares that campaign-level score for ranking purposes.
const findWorstPerformingGoogleAd = async (campaignId) => {
  const adGroups = await GoogleAdGroup.findAll({ where: { campaignId } });
  const adGroupIds = adGroups.map((ag) => ag.id);
  if (adGroupIds.length === 0) return null;

  const ads = await GoogleAd.findAll({ where: { adGroupId: adGroupIds } });
  if (ads.length === 0) return null;

  const insight = await GoogleAdInsight.findOne({ where: { campaignId }, order: [['syncedAt', 'DESC']] });
  // Without per-ad granularity, naming "the" worst ad isn't meaningful -
  // but naming the ad that's actually running with this campaign's real
  // performance context still gives a concrete, specific recommendation
  // rather than none at all. Picks the first ad deterministically.
  return { ad: ads[0], insight };
};

// Generates one grounded recommendation for a real, already-detected
// anomaly, on either platform. Deliberately lets the AI choose the
// action type itself from the valid set (validated before persisting)
// rather than a rigid type->action lookup table, since the right
// response genuinely depends on the specific numbers, not just the
// anomaly category.
//
// The actual generation logic, taking a real anomaly row directly - no
// membership check, usable by both the public per-anomaly function below
// and the system-level scheduler.
const generateRecommendationInternal = async (anomaly) => {
  const isGoogle = anomaly.platform === 'google';
  const campaign = isGoogle
    ? anomaly.googleCampaign || (await GoogleCampaign.findByPk(anomaly.googleCampaignId))
    : anomaly.campaign || (await MetaCampaign.findByPk(anomaly.campaignId));
  if (!campaign) throw new AppError('The campaign behind this anomaly no longer exists.', 400, 'VALIDATION_ERROR');

  // Observation window and minimum evidence. The campaign is read fresh; if it is still in its learning period, was changed too recently, or has too little
  // undisturbed data, NOTHING is recommended and the AI is not even asked (no AI cost either). The signal stays active and is looked at again on the next run.
  const platform = isGoogle ? 'google' : 'meta';
  const evaluated = await evaluateCampaign(campaign, platform);
  const significance = gates.significanceFor(anomaly.type, evaluated.evaluation.series);
  if (anomaly.type !== 'tracking_problem') {
    const before = await gates.gateForCampaign({ campaign, platform, action: 'any_change', evaluation: evaluated.evaluation });
    if (!before.allowed) {
      await anomaly.update({ recommendationDetail: { held: { stage: 'before_ai', action: 'any_change', gate: gates.summariseGate(before), heldAt: new Date() } } });
      await optimizationReview.refreshOutcome(anomaly).catch(() => null);
      return anomaly;
    }
  }

  let worstAd = null;
  let worstAdCreativeInfo = null;
  if (CREATIVE_RELEVANT_TYPES.includes(anomaly.type)) {
    if (isGoogle) {
      const found = await findWorstPerformingGoogleAd(anomaly.googleCampaignId);
      worstAd = found?.ad || null;
      if (worstAd) {
        worstAdCreativeInfo = `headlines: ${(worstAd.headlines || []).slice(0, 3).join(' / ')}`;
      }
    } else {
      worstAd = await findWorstPerformingMetaAd(anomaly.campaignId);
      if (worstAd) {
        const draftAd = await CampaignDraftAd.findOne({ where: { metaAdId: worstAd.metaAdId } });
        if (draftAd) {
          const analysis = await CreativeAnalysis.findOne({ where: { campaignDraftAdId: draftAd.id } });
          worstAdCreativeInfo = analysis ? `hook: ${analysis.hook}, format: ${analysis.format}, emotion: ${analysis.emotion}` : null;
        }
      }
    }
  }

  // Creative DNA's schema (hooks, visuals, formats) is built around
  // Meta's visual creative model and genuinely doesn't apply to Google
  // Search ads (headlines and descriptions, no visual element) - only
  // pulled in for Meta anomalies, not force-fit onto Google ones.
  const dnaContext =
    !isGoogle && CREATIVE_RELEVANT_TYPES.includes(anomaly.type) ? await getGuidanceText(anomaly.organizationId, 'meta').catch(() => null) : null;

  const promptParts = [
    `Platform: ${isGoogle ? 'Google Ads' : 'Meta Ads'}`,
    `Anomaly type: ${anomaly.type}`,
    `Campaign: ${campaign.name}`,
    `Real detection details: ${anomaly.explanation}`,
    `Supporting numbers: ${JSON.stringify(anomaly.supportingData)}`,
  ];
  if (worstAd) {
    promptParts.push(`\nSpecific ad in this campaign: "${worstAd.name}"${worstAdCreativeInfo ? ` (${worstAdCreativeInfo})` : ''}`);
  }
  if (dnaContext) {
    promptParts.push(`\n${dnaContext}`);
  }

  let raw;
  try {
    raw = await aiProvider.generateText({ json: true, system: SYSTEM_PROMPT, prompt: promptParts.join('\n'), maxTokens: 600 });
  } catch (err) {
    console.error('[anomalyRecommendation] AI call failed:', err.message);
    throw new AppError('Could not generate a recommendation right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed?.recommendationText || !VALID_ACTIONS.includes(parsed.recommendedAction)) {
    aiLog.failure({ operation: 'anomalyRecommendation', kind: 'invalid_shape', raw, detail: 'invalid response' });
    throw new AppError('Could not generate a valid recommendation. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  // The AI chose a specific change. THAT kind of change has its own cooldown and evidence requirements (a budget change needs far more than a creative refresh).
  // If they are not met, the recommendation becomes an explicit, recorded "holding off" - a first-class no-action - and is reconsidered automatically later.
  const chosenAction = RECOMMENDATION_TO_ACTION[parsed.recommendedAction] || parsed.recommendedAction;
  const specific = await gates.gateForCampaign({ campaign, platform, action: chosenAction, anomalyType: anomaly.type, evaluation: evaluated.evaluation });
  const held = !specific.allowed && !gates.UNGATED.includes(chosenAction);
  if (held) {
    parsed.aiRecommendation = { action: parsed.recommendedAction, text: parsed.recommendationText };
    parsed.recommendationText = `Holding off on "${specific.label.toLowerCase()}": ${specific.summary} This is re-checked automatically as data comes in.`;
    parsed.recommendedAction = 'no_action_needed';
  }

  // Confidence, evidence and risk are computed from the real numbers; the AI only supplied the reason. The stats come from the campaign's latest review.
  const review = await CampaignOptimizationReview.findOne({ where: { organizationId: anomaly.organizationId, campaignKey: `${anomaly.platform}:${isGoogle ? anomaly.googleCampaignId : anomaly.campaignId}` } });
  const recommendationDetail = buildRecommendationDetail({
    anomaly,
    action: parsed.recommendedAction,
    stats: { ...(review?.stats || {}), significance },
    reason: parsed.reason,
    extraEvidence: worstAd ? [`Weakest ad in this campaign: "${worstAd.name || `#${worstAd.id}`}"${worstAdCreativeInfo ? ` (${worstAdCreativeInfo})` : ''}.`] : [],
  });

  if (held) recommendationDetail.held = { stage: 'after_ai', action: chosenAction, gate: gates.summariseGate(specific), aiRecommendation: parsed.aiRecommendation, heldAt: new Date() };

  await anomaly.update({
    recommendationDetail,
    recommendationText: parsed.recommendationText,
    recommendedAction: parsed.recommendedAction,
    targetAdId: !isGoogle ? worstAd?.id || null : null,
    targetGoogleAdId: isGoogle ? worstAd?.id || null : null,
    recommendationGeneratedAt: new Date(),
  });
  // A "no action needed" answer settles the campaign's review as no_action; any other answer keeps it as action_recommended.
  await optimizationReview.refreshOutcome(anomaly).catch((err) => console.error('[anomalyRecommendation] could not refresh the review:', err.message));
  return anomaly;
};

const includeBothCampaigns = [
  { model: MetaCampaign, as: 'campaign' },
  { model: GoogleCampaign, as: 'googleCampaign' },
];

// Public, user-facing version - checks membership, looks up the real
// anomaly, then delegates to the internal core above.
const generateRecommendation = async (organizationId, userId, anomalyId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const anomaly = await CampaignAnomaly.findOne({ where: { id: anomalyId, organizationId }, include: includeBothCampaigns });
  if (!anomaly) throw new AppError('Anomaly not found.', 404, 'NOT_FOUND');
  return generateRecommendationInternal(anomaly);
};

// A change that was held back for lack of evidence is looked at again: when the gate for THAT change now passes, the hold is cleared so a fresh recommendation is made
// from the current data. (The old text is dropped, never executed late: it was written about data that has since moved on.)
const reconsiderHeld = async ({ organizationId }) => {
  const rows = await CampaignAnomaly.findAll({ where: { status: 'active', recommendationText: { [Op.ne]: null }, ...(organizationId ? { organizationId } : {}) }, include: includeBothCampaigns });
  let cleared = 0;
  for (const anomaly of rows) {
    const held = anomaly.recommendationDetail?.held;
    if (!held || held.stage !== 'after_ai') continue;
    try {
      const isGoogle = anomaly.platform === 'google';
      const campaign = isGoogle ? anomaly.googleCampaign : anomaly.campaign;
      if (!campaign) continue;
      const evaluated = await evaluateCampaign(campaign, anomaly.platform);
      const gate = await gates.gateForCampaign({ campaign, platform: anomaly.platform, action: held.action, anomalyType: anomaly.type, evaluation: evaluated.evaluation });
      if (gate.allowed) {
        await anomaly.update({ recommendationText: null, recommendedAction: null, recommendationDetail: null, recommendationGeneratedAt: null });
        cleared += 1;
      }
    } catch (err) {
      console.error(`[anomalyRecommendation] could not reconsider held anomaly ${anomaly.id}:`, err.message);
    }
  }
  return cleared;
};

// Generates recommendations for every active anomaly that doesn't have
// one yet, on either platform - so recommendations appear automatically
// after detection finds something new, without requiring a manual
// trigger per anomaly.
const generateMissingRecommendations = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  await reconsiderHeld({ organizationId });
  const anomalies = await CampaignAnomaly.findAll({
    where: { organizationId, status: 'active', recommendationText: null },
    include: includeBothCampaigns,
  });
  let generated = 0;
  for (const anomaly of anomalies) {
    try {
      const owner = anomaly.platform === 'google' ? anomaly.googleCampaign : anomaly.campaign;
      await runAs({ organizationId: owner && owner.organizationId, job: 'anomalyRecommendation' }, () => generateRecommendationInternal(anomaly));
      generated++;
    } catch (err) {
      console.error(`[anomalyRecommendation] failed for anomaly ${anomaly.id}:`, err.message);
    }
  }
  return { generated, totalCandidates: anomalies.length };
};

// After an answer that could not be used, the automatic run waits before paying for another: 2 hours, then 8, then a day each time. (It used to ask again on every run, every half
// hour, for as long as the problem was open.) A person can still ask at any moment.
const HOUR = 3600000;
const waitAfter = (failures) => [0, 2, 8][failures] * HOUR || 24 * HOUR;
const isWaiting = (anomaly, now = Date.now()) => {
  const f = anomaly.recommendationDetail && anomaly.recommendationDetail.failed;
  return !!f && now - new Date(f.at).getTime() < waitAfter(f.count);
};
const noteFailure = (anomaly) => anomaly.update({ recommendationDetail: { failed: { count: ((anomaly.recommendationDetail && anomaly.recommendationDetail.failed && anomaly.recommendationDetail.failed.count) || 0) + 1, at: new Date() } } }).catch(() => {});

// Genuinely system-level - no organization or user scoping, for the
// scheduler to call after each detection run across every platform in
// the entire system.
// `platform` ('meta' | 'google') limits it to that platform's anomalies; omitted = both.
const generateMissingRecommendationsForAll = async ({ platform } = {}) => {
  await reconsiderHeld({});
  const anomalies = await CampaignAnomaly.findAll({
    where: { status: 'active', recommendationText: null, ...(platform ? { platform } : {}), ...await require('./accountStatus.service').activeOnly() },
    include: includeBothCampaigns,
  });
  let generated = 0;
  for (const anomaly of anomalies) {
    if (isWaiting(anomaly)) continue;
    try {
      // named as this business's own upkeep, so its cost is recorded against it and the daily limit for automatic work counts it
      await runAs({ organizationId: anomaly.organizationId, job: 'anomalyRecommendation' }, () => generateRecommendationInternal(anomaly));
      generated++;
    } catch (err) {
      await noteFailure(anomaly);
      console.error(`[anomalyRecommendation] scheduled generation failed for anomaly ${anomaly.id}:`, err.message);
    }
  }
  return { generated, totalCandidates: anomalies.length };
};

module.exports = {
  generateRecommendation,
  generateMissingRecommendations,
  generateMissingRecommendationsForAll,
  findWorstPerformingMetaAd,
  findWorstPerformingGoogleAd,
  VALID_ACTIONS,
};
