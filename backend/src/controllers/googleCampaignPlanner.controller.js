const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const service = require('../services/googleCampaignPlanner.service');

const generate = catchAsync(async (req, res) => {
  const plan = await service.generatePlan(req.params.organizationId, req.user.id, req.body);
  return success(res, { plan }, null, 201);
});

const list = catchAsync(async (req, res) => {
  const plans = await service.listPlans(req.params.organizationId, req.user.id);
  return success(res, { plans });
});

const getOne = catchAsync(async (req, res) => {
  const plan = await service.getPlan(req.params.organizationId, req.user.id, req.params.planId);
  return success(res, { plan });
});

const remove = catchAsync(async (req, res) => {
  await service.deletePlan(req.params.organizationId, req.user.id, req.params.planId);
  return success(res, { message: 'Plan deleted.' });
});

module.exports = { generate, list, getOne, remove };
