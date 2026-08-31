const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const marketingGoalService = require('../services/marketingGoal.service');

const create = catchAsync(async (req, res) => {
  const goal = await marketingGoalService.createGoal(req.params.organizationId, req.user.id, req.body);
  return success(res, { goal }, null, 201);
});

const list = catchAsync(async (req, res) => {
  const goals = await marketingGoalService.listGoals(req.params.organizationId, req.user.id);
  return success(res, { goals });
});

const getOne = catchAsync(async (req, res) => {
  const goal = await marketingGoalService.getGoal(req.params.organizationId, req.user.id, req.params.goalId);
  return success(res, { goal });
});

const update = catchAsync(async (req, res) => {
  const goal = await marketingGoalService.updateGoal(
    req.params.organizationId,
    req.user.id,
    req.params.goalId,
    req.body
  );
  return success(res, { goal });
});

const remove = catchAsync(async (req, res) => {
  await marketingGoalService.deleteGoal(req.params.organizationId, req.user.id, req.params.goalId);
  return success(res, { message: 'Goal deleted.' });
});

const addCheckin = catchAsync(async (req, res) => {
  const goal = await marketingGoalService.addCheckin(
    req.params.organizationId,
    req.user.id,
    req.params.goalId,
    req.body
  );
  return success(res, { goal }, null, 201);
});

const addAutoCheckin = catchAsync(async (req, res) => {
  const goal = await marketingGoalService.addAutoCheckinFromEngagement(
    req.params.organizationId,
    req.user.id,
    req.params.goalId,
    req.body.periodDays
  );
  return success(res, { goal }, null, 201);
});

module.exports = { create, list, getOne, update, remove, addCheckin, addAutoCheckin };
