const { logHttpError } = require('../utils/httpErrorLog.util');
const axios = require('axios');
const {
  OptimizationAction,
  CampaignAnomaly,
  MetaAd,
  MetaAdSet,
  MetaAdAccount,
  MetaCampaign,
  MetaAdInsight,
  GoogleAd,
  GoogleAdGroup,
  GoogleCampaign,
  GoogleAdAccount,
  GoogleAdInsight,
} = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const gates = require('./optimizationGate.service');
const { evaluateCampaign } = require('./anomalyDetection.service');
const { runIdempotent } = require('./idempotency.service');
const { decrypt } = require('../utils/tokenEncryption.util');
const {
  NEVER_AUTO_EXECUTABLE,
  RECOMMENDATION_TO_ACTION,
  MAX_BUDGET_CHANGE_RATIO,
  getApprovalLevel,
  hasReachedDailyActionCap,
} = require('./optimization.service');
const { microsToUnits } = require('./googleAds.service');
const env = require('../config/env');
const { googleAdsHeaders } = require('../utils/googleAdsHeaders.util');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const MARKETING_BASE = `https://graph.facebook.com/${env.meta.marketingApiVersion}`;
const GOOGLE_ADS_BASE = `https://googleads.googleapis.com/${env.google.adsApiVersion}`;
// Fixed, conservative step size for autonomous budget actions - not
// whatever percentage an AI recommendation's free text might imply.
// Real safety caps need a bounded, predictable number, not something
// parsed out of prose. Same value, same reasoning, for both platforms -
// this is a policy decision, not something that should vary by platform.
const AUTONOMOUS_BUDGET_STEP = 0.15; // 15%, well inside the 30% hard cap
const MICROS_PER_UNIT = 1_000_000;

const getMetaAccessTokenForCampaign = async (campaignId) => {
  const campaign = await MetaCampaign.findByPk(campaignId);
  const account = await MetaAdAccount.unscoped().findByPk(campaign.adAccountId);
  return { campaign, accessToken: decrypt(account.accessToken) };
};

const getGoogleAccessTokenForCampaign = async (campaignId) => {
  const campaign = await GoogleCampaign.findByPk(campaignId);
  const account = await GoogleAdAccount.unscoped().findByPk(campaign.adAccountId);
  const tokenResponse = await axios.post('https://oauth2.googleapis.com/token', null, {
    params: {
      client_id: env.google.adsClientId,
      client_secret: env.google.adsClientSecret,
      refresh_token: decrypt(account.refreshToken),
      grant_type: 'refresh_token',
    },
  });
  return { campaign, account, accessToken: tokenResponse.data.access_token };
};

const googleHeaders = googleAdsHeaders;

// ---- Meta executors (unchanged from the original Step 41 build) ----

const executePauseAd = async (ad, accessToken) => {
  const previousStatus = ad.status;
  await axios.post(`${MARKETING_BASE}/${ad.metaAdId}`, null, { params: { status: 'PAUSED', access_token: accessToken } });
  await ad.update({ status: 'PAUSED' });
  return { previousValue: { status: previousStatus }, newValue: { status: 'PAUSED' }, description: `Paused ad "${ad.name}".` };
};

const executeBudgetChange = async (adSet, accessToken, direction) => {
  const currentBudget = Number(adSet.dailyBudget || 0);
  if (currentBudget <= 0) throw new AppError('No current budget to adjust.', 400, 'VALIDATION_ERROR');
  const ratio = Math.min(AUTONOMOUS_BUDGET_STEP, MAX_BUDGET_CHANGE_RATIO);
  const newBudget = direction === 'increase' ? currentBudget * (1 + ratio) : currentBudget * (1 - ratio);
  const newBudgetRounded = Math.round(newBudget * 100) / 100;

  await axios.post(`${MARKETING_BASE}/${adSet.metaAdSetId}`, null, {
    params: { daily_budget: Math.round(newBudgetRounded * 100), access_token: accessToken },
  });
  await adSet.update({ dailyBudget: newBudgetRounded });

  return {
    previousValue: { dailyBudget: currentBudget },
    newValue: { dailyBudget: newBudgetRounded },
    description: `${direction === 'increase' ? 'Increased' : 'Decreased'} daily budget for ad set "${adSet.name}" from ${currentBudget} to ${newBudgetRounded} (${(ratio * 100).toFixed(0)}% step, capped at ${(MAX_BUDGET_CHANGE_RATIO * 100).toFixed(0)}%).`,
  };
};

const executeShiftBudget = async (campaign, accessToken) => {
  const adSets = await MetaAdSet.findAll({ where: { campaignId: campaign.id } });
  if (adSets.length < 2) throw new AppError('Shifting budget needs at least 2 ad sets in this campaign.', 400, 'VALIDATION_ERROR');

  const scored = [];
  for (const as of adSets) {
    const ad = await MetaAd.findOne({ where: { adSetId: as.id } });
    const insight = ad ? await MetaAdInsight.findOne({ where: { adId: ad.id }, order: [['syncedAt', 'DESC']] }) : null;
    const score = insight?.revenue && insight?.spend > 0 ? Number(insight.revenue) / Number(insight.spend) : Number(insight?.ctr || 0);
    scored.push({ adSet: as, score });
  }
  scored.sort((a, b) => b.score - a.score);
  const best = scored[0].adSet;
  const worst = scored[scored.length - 1].adSet;
  if (best.id === worst.id) throw new AppError('No clear best/worst ad set to shift budget between.', 400, 'VALIDATION_ERROR');

  const ratio = Math.min(AUTONOMOUS_BUDGET_STEP, MAX_BUDGET_CHANGE_RATIO);
  const worstBudget = Number(worst.dailyBudget || 0);
  const bestBudget = Number(best.dailyBudget || 0);
  const shiftAmount = Math.round(worstBudget * ratio * 100) / 100;
  const newWorstBudget = Math.round((worstBudget - shiftAmount) * 100) / 100;
  const newBestBudget = Math.round((bestBudget + shiftAmount) * 100) / 100;

  await axios.post(`${MARKETING_BASE}/${worst.metaAdSetId}`, null, { params: { daily_budget: Math.round(newWorstBudget * 100), access_token: accessToken } });
  await worst.update({ dailyBudget: newWorstBudget });
  await axios.post(`${MARKETING_BASE}/${best.metaAdSetId}`, null, { params: { daily_budget: Math.round(newBestBudget * 100), access_token: accessToken } });
  await best.update({ dailyBudget: newBestBudget });

  return {
    previousValue: { worst: { name: worst.name, dailyBudget: worstBudget }, best: { name: best.name, dailyBudget: bestBudget } },
    newValue: { worst: { name: worst.name, dailyBudget: newWorstBudget }, best: { name: best.name, dailyBudget: newBestBudget } },
    description: `Shifted ${shiftAmount} from "${worst.name}" (lower performing) to "${best.name}" (higher performing).`,
  };
};

// ---- Google executors ----
// Same safety caps and step size, real, distinct mechanics: pausing an
// ad uses Google's compound resource name (ad_group~ad), and budget
// changes mutate the separate campaignBudget resource referenced by the
// campaign's stored google_budget_id, rather than a field on the
// campaign itself.

const executePauseAdGoogle = async (ad, customerId, accessToken, loginCustomerId) => {
  const previousStatus = ad.status;
  const adGroup = await GoogleAdGroup.findByPk(ad.adGroupId);
  const resourceName = `customers/${customerId}/adGroupAds/${adGroup.googleAdGroupId}~${ad.googleAdId}`;
  await axios.post(
    `${GOOGLE_ADS_BASE}/customers/${customerId}/adGroupAds:mutate`,
    { operations: [{ update: { resourceName, status: 'PAUSED' }, updateMask: 'status' }] },
    { headers: googleHeaders(accessToken, loginCustomerId) }
  );
  await ad.update({ status: 'PAUSED' });
  return { previousValue: { status: previousStatus }, newValue: { status: 'PAUSED' }, description: `Paused ad "${ad.name}".` };
};

const executeBudgetChangeGoogle = async (campaign, customerId, accessToken, direction, loginCustomerId) => {
  const currentBudget = Number(campaign.dailyBudget || 0);
  if (currentBudget <= 0) throw new AppError('No current budget to adjust.', 400, 'VALIDATION_ERROR');
  if (!campaign.googleBudgetId) throw new AppError('No budget resource found for this campaign.', 400, 'VALIDATION_ERROR');

  const ratio = Math.min(AUTONOMOUS_BUDGET_STEP, MAX_BUDGET_CHANGE_RATIO);
  const newBudget = direction === 'increase' ? currentBudget * (1 + ratio) : currentBudget * (1 - ratio);
  const newBudgetRounded = Math.round(newBudget * 100) / 100;

  await axios.post(
    `${GOOGLE_ADS_BASE}/customers/${customerId}/campaignBudgets:mutate`,
    { operations: [{ update: { resourceName: campaign.googleBudgetId, amountMicros: Math.round(newBudgetRounded * MICROS_PER_UNIT) }, updateMask: 'amount_micros' }] },
    { headers: googleHeaders(accessToken, loginCustomerId) }
  );
  await campaign.update({ dailyBudget: newBudgetRounded });

  return {
    previousValue: { dailyBudget: currentBudget },
    newValue: { dailyBudget: newBudgetRounded },
    description: `${direction === 'increase' ? 'Increased' : 'Decreased'} daily budget for campaign "${campaign.name}" from ${currentBudget} to ${newBudgetRounded} (${(ratio * 100).toFixed(0)}% step, capped at ${(MAX_BUDGET_CHANGE_RATIO * 100).toFixed(0)}%).`,
  };
};

// Google's budget granularity lives at the campaign level (not an
// ad-set-within-campaign level like Meta), so "shifting" for Google
// genuinely means moving budget between two DIFFERENT campaigns in the
// same account, not within one - a real structural difference, not an
// arbitrary choice.
const executeShiftBudgetGoogle = async (campaign, customerId, accessToken, loginCustomerId) => {
  const siblingCampaigns = await GoogleCampaign.findAll({ where: { adAccountId: campaign.adAccountId, status: 'ENABLED' } });
  if (siblingCampaigns.length < 2) throw new AppError('Shifting budget needs at least 2 active campaigns in this account.', 400, 'VALIDATION_ERROR');

  const scored = [];
  for (const c of siblingCampaigns) {
    const insight = await GoogleAdInsight.findOne({ where: { campaignId: c.id }, order: [['syncedAt', 'DESC']] });
    const score = insight?.conversionsValue && insight?.spend > 0 ? Number(insight.conversionsValue) / Number(insight.spend) : Number(insight?.ctr || 0);
    scored.push({ campaign: c, score });
  }
  scored.sort((a, b) => b.score - a.score);
  const best = scored[0].campaign;
  const worst = scored[scored.length - 1].campaign;
  if (best.id === worst.id) throw new AppError('No clear best/worst campaign to shift budget between.', 400, 'VALIDATION_ERROR');

  const ratio = Math.min(AUTONOMOUS_BUDGET_STEP, MAX_BUDGET_CHANGE_RATIO);
  const worstBudget = Number(worst.dailyBudget || 0);
  const bestBudget = Number(best.dailyBudget || 0);
  const shiftAmount = Math.round(worstBudget * ratio * 100) / 100;
  const newWorstBudget = Math.round((worstBudget - shiftAmount) * 100) / 100;
  const newBestBudget = Math.round((bestBudget + shiftAmount) * 100) / 100;

  await axios.post(
    `${GOOGLE_ADS_BASE}/customers/${customerId}/campaignBudgets:mutate`,
    { operations: [{ update: { resourceName: worst.googleBudgetId, amountMicros: Math.round(newWorstBudget * MICROS_PER_UNIT) }, updateMask: 'amount_micros' }] },
    { headers: googleHeaders(accessToken, loginCustomerId) }
  );
  await worst.update({ dailyBudget: newWorstBudget });
  await axios.post(
    `${GOOGLE_ADS_BASE}/customers/${customerId}/campaignBudgets:mutate`,
    { operations: [{ update: { resourceName: best.googleBudgetId, amountMicros: Math.round(newBestBudget * MICROS_PER_UNIT) }, updateMask: 'amount_micros' }] },
    { headers: googleHeaders(accessToken, loginCustomerId) }
  );
  await best.update({ dailyBudget: newBestBudget });

  return {
    previousValue: { worst: { name: worst.name, dailyBudget: worstBudget }, best: { name: best.name, dailyBudget: bestBudget } },
    newValue: { worst: { name: worst.name, dailyBudget: newWorstBudget }, best: { name: best.name, dailyBudget: newBestBudget } },
    description: `Shifted ${shiftAmount} from campaign "${worst.name}" (lower performing) to "${best.name}" (higher performing).`,
  };
};

// Deliberately does NOT auto-launch a new real ad on either platform -
// that would just be launch_replacement by another name.
const executeRefreshCreative = async () => ({
  previousValue: null,
  newValue: null,
  description: 'Flagged for creative refresh - generate new test variations and review before launching, this is not auto-launched.',
});

// The actual dispatcher - resolves the anomaly's platform, the real
// target, checks the hard block and the daily cap, then executes via the
// correct real API call for that platform. Used both for a genuinely
// autonomous run (ai_executes) and for a human explicitly approving a
// proposed action manually.
const executeAction = async (action) => {
  if (NEVER_AUTO_EXECUTABLE.includes(action.actionType) && action.executedAutonomously) {
    // Defense in depth - this should never be reachable given the
    // settings-layer block, but the execution engine independently
    // refuses too, regardless of platform, rather than trusting a
    // single check point.
    throw new AppError('This action type can never be executed autonomously.', 400, 'VALIDATION_ERROR');
  }

  const anomaly = await CampaignAnomaly.findByPk(action.anomalyId, {
    include: [
      { model: MetaAd, as: 'targetAd' },
      { model: GoogleAd, as: 'targetGoogleAd' },
    ],
  });
  if (!anomaly) throw new AppError('The anomaly behind this action no longer exists.', 400, 'VALIDATION_ERROR');

  let result;
  if (anomaly.platform === 'google') {
    const { campaign, account, accessToken } = await getGoogleAccessTokenForCampaign(anomaly.googleCampaignId);
    const customerId = account.googleCustomerId;

    if (action.actionType === 'pause_ad') {
      const ad = action.targetId ? await GoogleAd.findByPk(action.targetId) : anomaly.targetGoogleAd;
      if (!ad) throw new AppError('No specific ad found to pause.', 400, 'VALIDATION_ERROR');
      if (await hasReachedDailyActionCap('google_ad', ad.id)) throw new AppError('Daily autonomous action limit reached for this ad.', 400, 'VALIDATION_ERROR');
      result = await executePauseAdGoogle(ad, customerId, accessToken, account.loginCustomerId);
      await action.update({ platform: 'google', targetType: 'google_ad', targetId: ad.id });
    } else if (action.actionType === 'increase_budget' || action.actionType === 'decrease_budget') {
      if (await hasReachedDailyActionCap('google_campaign', campaign.id)) throw new AppError('Daily autonomous action limit reached for this campaign.', 400, 'VALIDATION_ERROR');
      result = await executeBudgetChangeGoogle(campaign, customerId, accessToken, action.actionType === 'increase_budget' ? 'increase' : 'decrease', account.loginCustomerId);
      await action.update({ platform: 'google', targetType: 'google_campaign', targetId: campaign.id });
    } else if (action.actionType === 'shift_budget') {
      if (await hasReachedDailyActionCap('google_campaign', campaign.id)) throw new AppError('Daily autonomous action limit reached for this campaign.', 400, 'VALIDATION_ERROR');
      result = await executeShiftBudgetGoogle(campaign, customerId, accessToken, account.loginCustomerId);
      await action.update({ platform: 'google', targetType: 'google_campaign', targetId: campaign.id });
    } else if (action.actionType === 'refresh_creative') {
      result = await executeRefreshCreative();
      await action.update({ platform: 'google' });
    } else {
      throw new AppError(`Action type "${action.actionType}" is not executable directly.`, 400, 'VALIDATION_ERROR');
    }
  } else {
    const { accessToken } = await getMetaAccessTokenForCampaign(anomaly.campaignId);
    const campaign = await MetaCampaign.findByPk(anomaly.campaignId);

    if (action.actionType === 'pause_ad') {
      const ad = action.targetId ? await MetaAd.findByPk(action.targetId) : await MetaAd.findOne({ where: { metaAdId: anomaly.targetAd?.metaAdId } });
      if (!ad) throw new AppError('No specific ad found to pause.', 400, 'VALIDATION_ERROR');
      if (await hasReachedDailyActionCap('meta_ad', ad.id)) throw new AppError('Daily autonomous action limit reached for this ad.', 400, 'VALIDATION_ERROR');
      result = await executePauseAd(ad, accessToken);
      await action.update({ targetType: 'meta_ad', targetId: ad.id });
    } else if (action.actionType === 'increase_budget' || action.actionType === 'decrease_budget') {
      const adSets = await MetaAdSet.findAll({ where: { campaignId: campaign.id } });
      if (adSets.length === 0) throw new AppError('No ad set found for this campaign.', 400, 'VALIDATION_ERROR');
      const adSet = adSets[0];
      if (await hasReachedDailyActionCap('meta_ad_set', adSet.id)) throw new AppError('Daily autonomous action limit reached for this ad set.', 400, 'VALIDATION_ERROR');
      result = await executeBudgetChange(adSet, accessToken, action.actionType === 'increase_budget' ? 'increase' : 'decrease');
      await action.update({ targetType: 'meta_ad_set', targetId: adSet.id });
    } else if (action.actionType === 'shift_budget') {
      // A shift moves money, so it shares the daily cap with budget changes on
      // the campaign's first ad set (the same budget the other branch moves).
      const shiftAdSet = await MetaAdSet.findOne({ where: { campaignId: campaign.id }, order: [['id', 'ASC']] });
      if (shiftAdSet && await hasReachedDailyActionCap('meta_ad_set', shiftAdSet.id)) throw new AppError('Daily autonomous action limit reached for this campaign.', 400, 'VALIDATION_ERROR');
      result = await executeShiftBudget(campaign, accessToken);
      if (shiftAdSet) await action.update({ targetType: 'meta_ad_set', targetId: shiftAdSet.id });
    } else if (action.actionType === 'refresh_creative') {
      result = await executeRefreshCreative();
    } else {
      throw new AppError(`Action type "${action.actionType}" is not executable directly.`, 400, 'VALIDATION_ERROR');
    }
  }

  await action.update({
    status: 'executed',
    previousValue: result.previousValue,
    newValue: result.newValue,
    description: result.description,
    executedAt: new Date(),
  });
  return action;
};

// Called by the scheduler after a new recommendation exists - checks the
// org's real, configured approval level for this action type (the SAME
// setting regardless of which platform the anomaly is on - this is
// exactly the point of unifying the decision layer), and only
// auto-executes when it's genuinely set to ai_executes (never for
// launch_replacement, hard-blocked regardless of any setting).
const processRecommendationForAutomationInternal = async (anomaly) => {
  const actionType = RECOMMENDATION_TO_ACTION[anomaly.recommendedAction];
  if (!actionType) return null;

  const existingAction = await OptimizationAction.findOne({ where: { anomalyId: anomaly.id } });
  if (existingAction) return null;

  const approvalLevel = await getApprovalLevel(anomaly.organizationId, actionType);
  // The optimizer never acts on its own when the evidence behind a recommendation is thin: it is proposed for a person to decide, whatever the approval setting says.
  const lowEvidence = anomaly.recommendationDetail?.confidence?.level === 'low';
  const shouldAutoExecute = approvalLevel === 'ai_executes' && !NEVER_AUTO_EXECUTABLE.includes(actionType) && !lowEvidence;

  // Defense in depth against the "changed on day 2, day 3, day 4" failure: right before acting on its own, the optimizer re-checks the observation window and the
  // evidence for THIS kind of change against the campaign as it is NOW. Another change made since the recommendation was written (even in this same run) starts a new
  // window. A blocked recommendation is never executed late: it was written about data that has moved on, so it is cleared and made again from fresh data.
  if (shouldAutoExecute) {
    const campaign = anomaly.platform === 'google' ? await GoogleCampaign.findByPk(anomaly.googleCampaignId) : await MetaCampaign.findByPk(anomaly.campaignId);
    if (campaign) {
      const evaluated = await evaluateCampaign(campaign, anomaly.platform);
      const gate = await gates.gateForCampaign({ campaign, platform: anomaly.platform, action: actionType, anomalyType: anomaly.type, evaluation: evaluated.evaluation });
      if (!gate.allowed) {
        await anomaly.update({ recommendationText: null, recommendedAction: null, recommendationGeneratedAt: null, recommendationDetail: { held: { stage: 'before_execute', action: actionType, gate: gates.summariseGate(gate), heldAt: new Date() } } });
        return null;
      }
    }
  }

  const action = await OptimizationAction.create({
    organizationId: anomaly.organizationId,
    platform: anomaly.platform,
    anomalyId: anomaly.id,
    actionType,
    status: 'proposed',
    description: anomaly.recommendationText || anomaly.explanation,
    executedAutonomously: shouldAutoExecute,
  });

  if (shouldAutoExecute) {
    try {
      await executeAction(action);
    } catch (err) {
      logHttpError(`[optimization] autonomous execution failed for action ${action.id}:`, err);
      await action.update({ status: 'failed', errorMessage: err.message });
    }
  }
  return action;
};

const listActions = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return OptimizationAction.findAll({
    where: { organizationId },
    include: [
      {
        model: CampaignAnomaly,
        as: 'anomaly',
        include: [
          { model: MetaCampaign, as: 'campaign', attributes: ['id', 'name'] },
          { model: GoogleCampaign, as: 'googleCampaign', attributes: ['id', 'name'] },
        ],
      },
    ],
    order: [['createdAt', 'DESC']],
  });
};

const approveAndExecuteInternal = async (organizationId, userId, actionId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const action = await OptimizationAction.findOne({ where: { id: actionId, organizationId } });
  if (!action) throw new AppError('Action not found.', 404, 'NOT_FOUND');
  if (action.status !== 'proposed') throw new AppError('This action has already been processed.', 400, 'VALIDATION_ERROR');

  await action.update({ status: 'approved', approvedByUserId: userId });
  try {
    return await executeAction(action);
  } catch (err) {
    await action.update({ status: 'failed', errorMessage: err.message });
    throw err;
  }
};

const rejectAction = async (organizationId, userId, actionId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const action = await OptimizationAction.findOne({ where: { id: actionId, organizationId } });
  if (!action) throw new AppError('Action not found.', 404, 'NOT_FOUND');
  if (action.status !== 'proposed') throw new AppError('This action has already been processed.', 400, 'VALIDATION_ERROR');
  await action.update({ status: 'rejected' });
  return action;
};

// System-level - no user context, for the scheduler to process every
// active anomaly with a recommendation across the entire system,
// regardless of platform.
// `platform` ('meta' | 'google') limits it to that platform's anomalies; omitted = both.
const processAllForAutomation = async ({ assertHeld, platform } = {}) => {
  const anomalies = await CampaignAnomaly.findAll({
    where: { status: 'active', ...(platform ? { platform } : {}), ...await require('./accountStatus.service').activeOnly() },
    include: [
      { model: MetaAd, as: 'targetAd' },
      { model: GoogleAd, as: 'targetGoogleAd' },
    ],
  });
  let processed = 0;
  for (const anomaly of anomalies) {
    if (!anomaly.recommendationText) continue;
    // Fencing: if this process lost its scheduler lease (it was paused, or the database was unreachable) another process is now responsible. Stop before touching a campaign.
    if (assertHeld) assertHeld();
    if (await require('./accountStatus.service').isBusinessSuspended(anomaly.organizationId)) continue; // suspended since this run began: its ads are not touched
    try {
      const action = await processRecommendationForAutomation(anomaly);
      if (action) processed++;
    } catch (err) {
      if (err.code === 'LEASE_LOST') throw err;
      console.error(`[optimization] processing failed for anomaly ${anomaly.id}:`, err.message);
    }
  }
  return { processed };
};

// Closes security audit #8/#9 for the optimization engine. Every one of
// these actions changes real ad spend or pauses a real ad, so a double
// click on Approve, or two overlapping scheduler ticks, must never apply
// the same change twice.
//
// Manual approval is keyed per action: the existing "status must still be
// proposed" check is a read-then-write race, so two simultaneous clicks
// could both pass it and both execute.
// Authorization runs BEFORE the idempotency claim (see the note on the
// campaign approvals): a replay is served from the cache without the
// inner function running, so the check can't live only inside it. The
// key is organization-scoped so a replay can never cross tenants.
const approveAndExecute = async (organizationId, userId, actionId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  return runIdempotent(`optimization-action-approve-${organizationId}-${actionId}`, async () => {
    const action = await approveAndExecuteInternal(organizationId, userId, actionId);
    return action.toJSON();
  });
};

// Autonomous processing is keyed per ANOMALY, not per action: the
// "no action exists yet" check followed by a create is the same kind of
// race, and two overlapping runs would each create their own action (with
// distinct ids) and each execute it - keying on the action would never
// have caught that.
const processRecommendationForAutomation = async (anomaly) => {
  // Cheap "is there anything to do at all" checks stay OUTSIDE the
  // idempotent section: a no-op must never be recorded under this key,
  // or an anomaly whose recommendation changes later would be blocked
  // forever. Only a genuine create-and-maybe-execute is guarded.
  if (!RECOMMENDATION_TO_ACTION[anomaly.recommendedAction]) return null;
  if (await OptimizationAction.findOne({ where: { anomalyId: anomaly.id } })) return null;

  try {
    return await runIdempotent(`optimization-anomaly-${anomaly.id}`, async () => {
      const action = await processRecommendationForAutomationInternal(anomaly);
      return action ? action.toJSON() : null;
    });
  } catch (err) {
    // Another run is already handling this exact anomaly - not an error
    // worth surfacing, just nothing for this run to do.
    if (err.code === 'OPERATION_IN_PROGRESS') return null;
    throw err;
  }
};

module.exports = { listActions, approveAndExecute, rejectAction, processRecommendationForAutomation, processAllForAutomation };
