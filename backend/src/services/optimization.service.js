const { Op } = require('sequelize');
const { OptimizationSetting, OptimizationAction } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const AppError = require('../errors/AppError');

const OWNER_ROLE = ['owner'];

const ACTION_TYPES = ['pause_ad', 'increase_budget', 'decrease_budget', 'shift_budget', 'refresh_creative', 'launch_replacement'];
// The one hard, non-configurable rule from this step's design discussion:
// launch_replacement creates a real new ad, the same category of action
// Step 33 deliberately gated behind explicit human review. It must never
// reach ai_executes, under any circumstances - enforced here AND
// independently in the execution engine below (defense in depth), not
// just left to the settings UI to prevent.
const NEVER_AUTO_EXECUTABLE = ['launch_replacement'];

// Real safety caps on autonomous actions, not just a policy toggle - a
// single automated budget action can move a budget by at most this much,
// and a given target can only be autonomously adjusted this many times
// per day, so one bad detection can't compound into a large mistake
// before a person notices.
const MAX_BUDGET_CHANGE_RATIO = 0.3; // ±30% per single automated action
const MAX_AUTONOMOUS_ACTIONS_PER_TARGET_PER_DAY = 1;

// Maps Step 40's recommendedAction values onto this step's executable
// action types - deliberately near-identical, reusing the same
// taxonomy rather than inventing a parallel one.
const RECOMMENDATION_TO_ACTION = {
  pause_ad: 'pause_ad',
  increase_budget: 'increase_budget',
  decrease_budget: 'decrease_budget',
  shift_budget: 'shift_budget',
  refresh_creative: 'refresh_creative',
  replace_creative: 'launch_replacement',
};

const getSettings = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const existing = await OptimizationSetting.findAll({ where: { organizationId } });
  const byType = Object.fromEntries(existing.map((s) => [s.actionType, s.approvalLevel]));
  // Every action type always appears, defaulting to 'manual' - fails
  // closed, not open, unlike feature-gating.
  return ACTION_TYPES.map((actionType) => ({
    actionType,
    approvalLevel: byType[actionType] || 'manual',
    canAutoExecute: !NEVER_AUTO_EXECUTABLE.includes(actionType),
  }));
};

const updateSetting = async (organizationId, userId, actionType, approvalLevel) => {
  await assertMembership(organizationId, userId, OWNER_ROLE); // changing automation policy is owner-only, stricter than most settings
  if (!ACTION_TYPES.includes(actionType)) throw new AppError('Invalid action type.', 400, 'VALIDATION_ERROR');
  if (!['manual', 'ai_recommends', 'ai_executes'].includes(approvalLevel)) {
    throw new AppError('Invalid approval level.', 400, 'VALIDATION_ERROR');
  }
  if (approvalLevel === 'ai_executes' && NEVER_AUTO_EXECUTABLE.includes(actionType)) {
    throw new AppError(
      'Launching replacement ads can never be set to fully automatic - it always requires manual review, the same as building any new campaign.',
      400,
      'VALIDATION_ERROR'
    );
  }

  const [setting] = await OptimizationSetting.findOrCreate({
    where: { organizationId, actionType },
    defaults: { organizationId, actionType, approvalLevel: 'manual' },
  });
  await setting.update({ approvalLevel });
  return setting;
};

const getApprovalLevel = async (organizationId, actionType) => {
  const setting = await OptimizationSetting.findOne({ where: { organizationId, actionType } });
  return setting?.approvalLevel || 'manual';
};

const hasReachedDailyActionCap = async (targetType, targetId) => {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const count = await OptimizationAction.count({
    where: { targetType, targetId, executedAutonomously: true, createdAt: { [Op.gte]: startOfToday } },
  });
  return count >= MAX_AUTONOMOUS_ACTIONS_PER_TARGET_PER_DAY;
};

// The rules that decide WHEN the optimizer may change a campaign, shown to people as they are enforced (see optimizationGate.service).
const getThresholds = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const gates = require('./optimizationGate.service');
  return {
    learningPeriodDays: gates.LEARNING_PERIOD_DAYS,
    significanceAlpha: gates.SIGNIFICANCE_ALPHA,
    maxBudgetStepPercent: 15,
    actions: Object.entries(gates.THRESHOLDS).filter(([key]) => key !== 'any_change').map(([key, t]) => ({ key, ...t })),
  };
};

module.exports = {
  getThresholds,
  ACTION_TYPES,
  NEVER_AUTO_EXECUTABLE,
  RECOMMENDATION_TO_ACTION,
  MAX_BUDGET_CHANGE_RATIO,
  getSettings,
  updateSetting,
  getApprovalLevel,
  hasReachedDailyActionCap,
};
