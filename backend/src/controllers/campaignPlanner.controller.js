const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const campaignPlannerService = require('../services/campaignPlanner.service');

const generate = catchAsync(async (req, res) => {
  const plan = await campaignPlannerService.generatePlan(req.params.organizationId, req.user.id, req.body);
  return success(res, { plan }, null, 201);
});

const list = catchAsync(async (req, res) => {
  const plans = await campaignPlannerService.listPlans(req.params.organizationId, req.user.id);
  return success(res, { plans });
});

const getOne = catchAsync(async (req, res) => {
  const plan = await campaignPlannerService.getPlan(req.params.organizationId, req.user.id, req.params.planId);
  return success(res, { plan });
});

const remove = catchAsync(async (req, res) => {
  await campaignPlannerService.deletePlan(req.params.organizationId, req.user.id, req.params.planId);
  return success(res, { message: 'Campaign plan deleted.' });
});

module.exports = { generate, list, getOne, remove };
