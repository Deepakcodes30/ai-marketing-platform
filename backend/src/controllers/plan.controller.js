const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const planService = require('../services/plan.service');

const listFeatures = catchAsync(async (req, res) => {
  const features = await planService.listFeatures();
  return success(res, { features });
});

const listPlans = catchAsync(async (req, res) => {
  const plans = await planService.listPlans();
  return success(res, { plans });
});

const getPlan = catchAsync(async (req, res) => {
  const plan = await planService.getPlan(req.params.planId);
  return success(res, { plan });
});

const createPlan = catchAsync(async (req, res) => {
  const plan = await planService.createPlan(req.body);
  return success(res, { plan }, null, 201);
});

const updatePlan = catchAsync(async (req, res) => {
  const plan = await planService.updatePlan(req.params.planId, req.body);
  return success(res, { plan });
});

const deletePlan = catchAsync(async (req, res) => {
  await planService.deletePlan(req.params.planId);
  return success(res, { message: 'Plan deleted.' });
});

const addFeature = catchAsync(async (req, res) => {
  const plan = await planService.addFeatureToPlan(req.params.planId, req.body.featureKey);
  return success(res, { plan });
});

const removeFeature = catchAsync(async (req, res) => {
  const plan = await planService.removeFeatureFromPlan(req.params.planId, req.params.featureKey);
  return success(res, { plan });
});

const setOrganizationPlan = catchAsync(async (req, res) => {
  const organization = await planService.setOrganizationPlan(
    req.params.organizationId,
    req.user.id,
    req.body.planId
  );
  return success(res, { organization });
});

module.exports = {
  listFeatures,
  listPlans,
  getPlan,
  createPlan,
  updatePlan,
  deletePlan,
  addFeature,
  removeFeature,
  setOrganizationPlan,
};
