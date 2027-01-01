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
  setOrganizationPlan,
};
