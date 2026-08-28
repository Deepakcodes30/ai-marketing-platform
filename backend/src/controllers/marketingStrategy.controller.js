const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const marketingStrategyService = require('../services/marketingStrategy.service');

const generate = catchAsync(async (req, res) => {
  const strategy = await marketingStrategyService.generateStrategy(
    req.params.organizationId,
    req.user.id,
    req.body.goal
  );
  return success(res, { strategy }, null, 201);
});

const list = catchAsync(async (req, res) => {
  const strategies = await marketingStrategyService.listStrategies(req.params.organizationId, req.user.id);
  return success(res, { strategies });
});

const remove = catchAsync(async (req, res) => {
  await marketingStrategyService.deleteStrategy(req.params.organizationId, req.user.id, req.params.strategyId);
  return success(res, { message: 'Strategy deleted.' });
});

module.exports = { generate, list, remove };
