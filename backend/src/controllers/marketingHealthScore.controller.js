const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const healthScoreService = require('../services/marketingHealthScore.service');

const calculate = catchAsync(async (req, res) => {
  const score = await healthScoreService.calculateScore(req.params.organizationId, req.user.id);
  return success(res, { score }, null, 201);
});

const list = catchAsync(async (req, res) => {
  const scores = await healthScoreService.listScores(req.params.organizationId, req.user.id);
  return success(res, { scores });
});

module.exports = { calculate, list };
