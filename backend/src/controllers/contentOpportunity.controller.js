const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const service = require('../services/contentOpportunity.service');

const generate = catchAsync(async (req, res) => {
  const { opportunities, dropped, adjusted } = await service.generateOpportunities(req.params.organizationId, req.user.id, req.body);
  return success(res, { opportunities, dropped, adjusted }, null, 201);
});

const list = catchAsync(async (req, res) => {
  const opportunities = await service.listOpportunities(req.params.organizationId, req.user.id, req.query);
  return success(res, { opportunities });
});

const getOne = catchAsync(async (req, res) => {
  const opportunity = await service.getOpportunity(req.params.organizationId, req.user.id, req.params.opportunityId);
  return success(res, { opportunity });
});

const updateStatus = catchAsync(async (req, res) => {
  const opportunity = await service.updateStatus(req.params.organizationId, req.user.id, req.params.opportunityId, req.body.status);
  return success(res, { opportunity });
});

const remove = catchAsync(async (req, res) => {
  await service.deleteOpportunity(req.params.organizationId, req.user.id, req.params.opportunityId);
  return success(res, { message: 'Content opportunity deleted.' });
});

module.exports = { generate, list, getOne, updateStatus, remove };
