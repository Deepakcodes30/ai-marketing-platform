const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const service = require('../services/creativeBrief.service');

const generate = catchAsync(async (req, res) => {
  const brief = await service.generateBrief(req.params.organizationId, req.user.id, req.body);
  return success(res, { brief }, null, 201);
});

const list = catchAsync(async (req, res) => {
  const briefs = await service.listBriefs(req.params.organizationId, req.user.id, req.query);
  return success(res, { briefs });
});

const getOne = catchAsync(async (req, res) => {
  const brief = await service.getBrief(req.params.organizationId, req.user.id, req.params.briefId);
  return success(res, { brief });
});

const remove = catchAsync(async (req, res) => {
  await service.deleteBrief(req.params.organizationId, req.user.id, req.params.briefId);
  return success(res, { message: 'Creative brief deleted.' });
});

module.exports = { generate, list, getOne, remove };
