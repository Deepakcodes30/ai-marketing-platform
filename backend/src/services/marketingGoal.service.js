const { MarketingGoal, MarketingGoalCheckin, InboxItem } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const AppError = require('../errors/AppError');
const { Op } = require('sequelize');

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

const listGoals = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return MarketingGoal.findAll({ where: { organizationId }, order: [['createdAt', 'DESC']], ...withLatestCheckin });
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
const addAutoCheckinFromEngagement = async (organizationId, userId, goalId, periodDays = 30) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const goal = await MarketingGoal.findOne({ where: { id: goalId, organizationId } });
  if (!goal) throw new AppError('Goal not found.', 404, 'NOT_FOUND');
  if (goal.metric !== 'engagement') {
    throw new AppError(
      'Auto check-in from real data is only available for the "engagement" metric right now - other metrics still need a manual check-in.',
      400,
      'VALIDATION_ERROR'
    );
  }

  const since = new Date(Date.now() - periodDays * 24 * 60 * 60 * 1000);
  const count = await InboxItem.count({
    where: {
      organizationId,
      type: { [Op.in]: ['comment', 'message'] },
      receivedAt: { [Op.gte]: since },
    },
  });

  await MarketingGoalCheckin.create({
    goalId,
    actualValue: count,
    note: `Auto-recorded: ${count} comments/messages received in the last ${periodDays} days (from Social Inbox).`,
    recordedAt: new Date().toISOString().slice(0, 10),
  });

  return MarketingGoal.findOne({ where: { id: goalId, organizationId }, ...withAllCheckins });
};

module.exports = { createGoal, listGoals, getGoal, updateGoal, deleteGoal, addCheckin, addAutoCheckinFromEngagement };
