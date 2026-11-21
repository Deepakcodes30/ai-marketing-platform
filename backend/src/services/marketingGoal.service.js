const { MarketingGoal, MarketingGoalCheckin, InboxItem } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { getFollowerGrowth } = require('./socialGrowth.service');
const { getDashboardSummary } = require('./metaAds.service');
const AppError = require('../errors/AppError');
const { Op } = require('sequelize');
const { currentGoalWhere } = require('../utils/goalStatus.util');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const withLatestCheckin = {
  include: [{ model: MarketingGoalCheckin, as: 'checkins', separate: true, limit: 1, order: [['recordedAt', 'DESC']] }],
};

const withAllCheckins = {
  include: [{ model: MarketingGoalCheckin, as: 'checkins', separate: true, order: [['recordedAt', 'DESC']] }],
};

const createGoal = async (organizationId, userId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  return MarketingGoal.create({ ...data, organizationId });
};

// current: true returns only goals that are live today (active, started, not past their target date) - what Home and the AI should show.
// The goals page asks for everything, so ended, paused and finished goals stay visible there.
const listGoals = async (organizationId, userId, { current = false } = {}) => {
  await assertMembership(organizationId, userId);
  return MarketingGoal.findAll({ where: { organizationId, ...(current ? currentGoalWhere() : {}) }, order: [['createdAt', 'DESC']], ...withLatestCheckin });
};

const getGoal = async (organizationId, userId, goalId) => {
  await assertMembership(organizationId, userId);
  const goal = await MarketingGoal.findOne({ where: { id: goalId, organizationId }, ...withAllCheckins });
  if (!goal) throw new AppError('Goal not found.', 404, 'NOT_FOUND');
  return goal;
};

const updateGoal = async (organizationId, userId, goalId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const goal = await MarketingGoal.findOne({ where: { id: goalId, organizationId } });
  if (!goal) throw new AppError('Goal not found.', 404, 'NOT_FOUND');
  await goal.update(data);
  return goal;
};

const deleteGoal = async (organizationId, userId, goalId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const goal = await MarketingGoal.findOne({ where: { id: goalId, organizationId } });
  if (!goal) throw new AppError('Goal not found.', 404, 'NOT_FOUND');
  await goal.destroy(); // cascades to checkins
};

const addCheckin = async (organizationId, userId, goalId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const goal = await MarketingGoal.findOne({ where: { id: goalId, organizationId } });
  if (!goal) throw new AppError('Goal not found.', 404, 'NOT_FOUND');

  const recordedAt = data.recordedAt || new Date().toISOString().slice(0, 10);
  await MarketingGoalCheckin.create({ goalId, actualValue: data.actualValue, note: data.note, recordedAt });

  return MarketingGoal.findOne({ where: { id: goalId, organizationId }, ...withAllCheckins });
};

// Wires the 'engagement' metric to something real instead of a manually
// typed guess - counts actual comments/messages received in the period
// (Step 28's inbox), the one social-data source already collected without
// needing a new Meta API call. 'social_growth' (follower count) isn't
// covered here - that would need a new Meta call (follower count isn't
// something already fetched) plus a snapshot history to show growth over
// time, not just a point-in-time number, so it stays a manual metric for
// now rather than being half-wired.
const addAutoCheckin = async (organizationId, userId, goalId, periodDays = 30) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const goal = await MarketingGoal.findOne({ where: { id: goalId, organizationId } });
  if (!goal) throw new AppError('Goal not found.', 404, 'NOT_FOUND');

  let actualValue;
  let note;

  if (goal.metric === 'engagement') {
    const since = new Date(Date.now() - periodDays * 24 * 60 * 60 * 1000);
    actualValue = await InboxItem.count({
      where: {
        organizationId,
        type: { [Op.in]: ['comment', 'message'] },
        receivedAt: { [Op.gte]: since },
      },
    });
    note = `Auto-recorded: ${actualValue} comments/messages received in the last ${periodDays} days (from Social Inbox).`;
  } else if (goal.metric === 'social_growth') {
    const result = await getFollowerGrowth(organizationId, periodDays);
    if (result.accountsWithData === 0) {
      throw new AppError(
        'No follower history yet - snapshots are captured daily starting from when an account is connected, so there\'s nothing to compare against yet. Check back after at least one day.',
        400,
        'VALIDATION_ERROR'
      );
    }
    actualValue = result.growth;
    note = `Auto-recorded: ${result.growth >= 0 ? '+' : ''}${result.growth} followers across ${result.accountsWithData} connected account(s) over the last ${periodDays} days (${result.previousTotal} → ${result.currentTotal}).`;
  } else if (goal.metric === 'revenue' || goal.metric === 'roas') {
    const summary = await getDashboardSummary(organizationId, userId);
    if (summary.campaignsWithData === 0) {
      throw new AppError(
        'No Meta Ads performance data yet - connect an ad account and sync campaigns first.',
        400,
        'VALIDATION_ERROR'
      );
    }
    if (goal.metric === 'revenue') {
      actualValue = summary.revenue;
      note = `Auto-recorded: ${summary.revenue} in tracked revenue across ${summary.campaignsWithData} campaign(s) (from Meta Ads Dashboard).`;
    } else {
      if (summary.roas == null) {
        throw new AppError('No spend recorded yet on your Meta Ads campaigns, so ROAS can\'t be calculated.', 400, 'VALIDATION_ERROR');
      }
      actualValue = summary.roas;
      note = `Auto-recorded: ${summary.roas.toFixed(2)}x ROAS across ${summary.campaignsWithData} campaign(s) (from Meta Ads Dashboard).`;
    }
  } else {
    throw new AppError(
      'Auto check-in from real data is only available for "engagement", "social_growth", "revenue", and "roas" metrics right now - other metrics still need a manual check-in.',
      400,
      'VALIDATION_ERROR'
    );
  }

  await MarketingGoalCheckin.create({
    goalId,
    actualValue,
    note,
    recordedAt: new Date().toISOString().slice(0, 10),
  });

  return MarketingGoal.findOne({ where: { id: goalId, organizationId }, ...withAllCheckins });
};

module.exports = { createGoal, listGoals, getGoal, updateGoal, deleteGoal, addCheckin, addAutoCheckin };
