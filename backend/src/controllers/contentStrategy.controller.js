const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const contentStrategyService = require('../services/contentStrategy.service');

const generate = catchAsync(async (req, res) => {
  const strategy = await contentStrategyService.generateContentStrategy(req.params.organizationId, req.user.id);
  return success(res, { strategy }, null, 201);
});

const list = catchAsync(async (req, res) => {
  const strategies = await contentStrategyService.listContentStrategies(req.params.organizationId, req.user.id);
  return success(res, { strategies });
});

const remove = catchAsync(async (req, res) => {
  await contentStrategyService.deleteContentStrategy(req.params.organizationId, req.user.id, req.params.strategyId);
  return success(res, { message: 'Content strategy deleted.' });
});

module.exports = { generate, list, remove };
