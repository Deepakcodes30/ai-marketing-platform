const { MarketingGoal, MarketingGoalCheckin } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const AppError = require('../errors/AppError');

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

module.exports = { createGoal, listGoals, getGoal, updateGoal, deleteGoal, addCheckin };
