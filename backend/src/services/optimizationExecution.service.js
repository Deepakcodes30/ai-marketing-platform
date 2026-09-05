const axios = require('axios');
const {
  OptimizationAction,
  CampaignAnomaly,
  MetaAd,
  MetaAdSet,
  MetaAdAccount,
  MetaCampaign,
  MetaAdInsight,
} = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { decrypt } = require('../utils/tokenEncryption.util');
const {
  NEVER_AUTO_EXECUTABLE,
  RECOMMENDATION_TO_ACTION,
  MAX_BUDGET_CHANGE_RATIO,
  getApprovalLevel,
  hasReachedDailyActionCap,
} = require('./optimization.service');
const env = require('../config/env');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const MARKETING_BASE = `https://graph.facebook.com/${env.meta.marketingApiVersion}`;
// Fixed, conservative step size for autonomous budget actions - not
// whatever percentage an AI recommendation's free text might imply.
// Real safety caps need a bounded, predictable number, not something
// parsed out of prose.
const AUTONOMOUS_BUDGET_STEP = 0.15; // 15%, well inside the 30% hard cap

const getAccessTokenForCampaign = async (campaignId) => {
  const campaign = await MetaCampaign.findByPk(campaignId);
  const account = await MetaAdAccount.findByPk(campaign.adAccountId);
  return { account, accessToken: decrypt(account.accessToken) };
};

// Pause a specific real ad on Meta - status change only, no budget/spend
// implications beyond stopping delivery, which is why this is the
// lowest-risk action type to allow fully automatic.
const executePauseAd = async (action, ad, accessToken) => {
  const previousStatus = ad.status;
  await axios.post(`${MARKETING_BASE}/${ad.metaAdId}`, null, { params: { status: 'PAUSED', access_token: accessToken } });
  await ad.update({ status: 'PAUSED' });
  return { previousValue: { status: previousStatus }, newValue: { status: 'PAUSED' }, description: `Paused ad "${ad.name}".` };
};

// Adjusts a real ad set's daily budget by a fixed, conservative step
// (never whatever an AI's prose implied), applying the hard cap.
const executeBudgetChange = async (action, adSet, accessToken, direction) => {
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

// Moves budget between the best and worst-performing ad set in a
// campaign - only applicable with 2+ ad sets, and uses the same fixed,
// conservative step as a single budget change.
const executeShiftBudget = async (action, campaign, accessToken) => {
  const adSets = await MetaAdSet.findAll({ where: { campaignId: campaign.id } });
  if (adSets.length < 2) {
    throw new AppError('Shifting budget needs at least 2 ad sets in this campaign.', 400, 'VALIDATION_ERROR');
  }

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

// Deliberately does NOT auto-launch a new real ad - that would just be
// launch_replacement by another name, contradicting this step's own
// design decision. Autonomous "refresh" only ever generates draft
// content for a human to review and launch through the existing,
// approval-gated Campaign Builder flow.
const executeRefreshCreative = async () => {
  return {
    previousValue: null,
    newValue: null,
    description: 'Flagged for creative refresh - generate new test variations in Creative Testing and review before launching, this is not auto-launched.',
  };
};

// The actual dispatcher - resolves the real target, checks the hard
// block and the daily cap, then executes via the correct real Meta call.
// Used both for a genuinely autonomous run (ai_executes) and for a
// human explicitly approving a proposed action manually.
const executeAction = async (action) => {
  if (NEVER_AUTO_EXECUTABLE.includes(action.actionType) && action.executedAutonomously) {
    // Defense in depth - this should never be reachable given the
    // settings-layer block, but the execution engine independently
    // refuses too, rather than trusting a single check point.
    throw new AppError('This action type can never be executed autonomously.', 400, 'VALIDATION_ERROR');
  }

  const anomaly = await CampaignAnomaly.findByPk(action.anomalyId, { include: [{ model: MetaAd, as: 'targetAd' }] });
  if (!anomaly) throw new AppError('The anomaly behind this action no longer exists.', 400, 'VALIDATION_ERROR');
  const { accessToken } = await getAccessTokenForCampaign(anomaly.campaignId);
  const campaign = await MetaCampaign.findByPk(anomaly.campaignId);

  let result;
  if (action.actionType === 'pause_ad') {
    const ad = action.targetId ? await MetaAd.findByPk(action.targetId) : await MetaAd.findOne({ where: { metaAdId: anomaly.targetAd?.metaAdId } });
    if (!ad) throw new AppError('No specific ad found to pause.', 400, 'VALIDATION_ERROR');
    if (await hasReachedDailyActionCap('meta_ad', ad.id)) throw new AppError('Daily autonomous action limit reached for this ad.', 400, 'VALIDATION_ERROR');
    result = await executePauseAd(action, ad, accessToken);
    await action.update({ targetType: 'meta_ad', targetId: ad.id });
  } else if (action.actionType === 'increase_budget' || action.actionType === 'decrease_budget') {
    const adSets = await MetaAdSet.findAll({ where: { campaignId: campaign.id } });
    if (adSets.length === 0) throw new AppError('No ad set found for this campaign.', 400, 'VALIDATION_ERROR');
    const adSet = adSets[0];
    if (await hasReachedDailyActionCap('meta_ad_set', adSet.id)) throw new AppError('Daily autonomous action limit reached for this ad set.', 400, 'VALIDATION_ERROR');
    result = await executeBudgetChange(action, adSet, accessToken, action.actionType === 'increase_budget' ? 'increase' : 'decrease');
    await action.update({ targetType: 'meta_ad_set', targetId: adSet.id });
  } else if (action.actionType === 'shift_budget') {
    result = await executeShiftBudget(action, campaign, accessToken);
  } else if (action.actionType === 'refresh_creative') {
    result = await executeRefreshCreative();
  } else {
    throw new AppError(`Action type "${action.actionType}" is not executable directly.`, 400, 'VALIDATION_ERROR');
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
// org's real, configured approval level for this action type, and only
// auto-executes when it's genuinely set to ai_executes (never for
// launch_replacement, hard-blocked regardless of any setting).
const processRecommendationForAutomation = async (anomaly) => {
  const actionType = RECOMMENDATION_TO_ACTION[anomaly.recommendedAction];
  if (!actionType) return null; // e.g. investigate_tracking / no_action_needed aren't executable actions

  const existingAction = await OptimizationAction.findOne({ where: { anomalyId: anomaly.id } });
  if (existingAction) return null; // already proposed/executed for this anomaly

  const approvalLevel = await getApprovalLevel(anomaly.organizationId, actionType);
  const shouldAutoExecute = approvalLevel === 'ai_executes' && !NEVER_AUTO_EXECUTABLE.includes(actionType);

  const action = await OptimizationAction.create({
    organizationId: anomaly.organizationId,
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
      console.error(`[optimization] autonomous execution failed for action ${action.id}:`, err.response?.data || err.message);
      await action.update({ status: 'failed', errorMessage: err.message });
    }
  }
  return action;
};

const listActions = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return OptimizationAction.findAll({
    where: { organizationId },
    include: [{ model: CampaignAnomaly, as: 'anomaly', include: [{ model: MetaCampaign, as: 'campaign', attributes: ['id', 'name'] }] }],
    order: [['createdAt', 'DESC']],
  });
};

// A human explicitly approving and running a proposed action - the
// manual path for anything at 'manual' or 'ai_recommends' approval
// level, or for launch_replacement which can only ever be manual.
const approveAndExecute = async (organizationId, userId, actionId) => {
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
// active anomaly with a recommendation across the entire system.
const processAllForAutomation = async () => {
  const anomalies = await CampaignAnomaly.findAll({
    where: { status: 'active' },
    include: [{ model: MetaAd, as: 'targetAd' }],
  });
  let processed = 0;
  for (const anomaly of anomalies) {
    if (!anomaly.recommendationText) continue;
    try {
      const action = await processRecommendationForAutomation(anomaly);
      if (action) processed++;
    } catch (err) {
      console.error(`[optimization] processing failed for anomaly ${anomaly.id}:`, err.message);
    }
  }
  return { processed };
};

module.exports = { listActions, approveAndExecute, rejectAction, processRecommendationForAutomation, processAllForAutomation };
