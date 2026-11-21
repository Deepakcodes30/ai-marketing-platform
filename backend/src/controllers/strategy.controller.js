const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const strategyService = require('../services/strategy.service');
const marketingStrategyService = require('../services/marketingStrategy.service');
const contentStrategyService = require('../services/contentStrategy.service');

const get = catchAsync(async (req, res) => success(res, await strategyService.getStrategy(req.params.organizationId, req.user.id)));

const generateMarketing = catchAsync(async (req, res) => {
  const version = await marketingStrategyService.generateStrategy(req.params.organizationId, req.user.id, req.body.goal);
  return success(res, { version: version.version, strategy: await strategyService.getStrategy(req.params.organizationId, req.user.id) }, null, 201);
});

const generateContent = catchAsync(async (req, res) => {
  const version = await contentStrategyService.generateContentStrategy(req.params.organizationId, req.user.id);
  return success(res, { version: version.version, strategy: await strategyService.getStrategy(req.params.organizationId, req.user.id) }, null, 201);
});

const removeVersion = catchAsync(async (req, res) => {
  await strategyService.deleteVersion(req.params.organizationId, req.user.id, req.params.versionId);
  return success(res, { message: 'Strategy version removed.' });
});

module.exports = { get, generateMarketing, generateContent, removeVersion };
