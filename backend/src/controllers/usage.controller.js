const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const usageService = require('../services/usage.service');

const record = catchAsync(async (req, res) => {
  const result = await usageService.record(req.params.organizationId, req.user.id, req.body.events);
  return success(res, result, null, 201);
});

const summary = catchAsync(async (req, res) => {
  const data = await usageService.summary(req.params.organizationId, req.user.id, req.query.days);
  return success(res, data);
});

module.exports = { record, summary };
