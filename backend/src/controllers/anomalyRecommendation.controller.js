const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const recommendationService = require('../services/anomalyRecommendation.service');

const generateOne = catchAsync(async (req, res) => {
  const anomaly = await recommendationService.generateRecommendation(req.params.organizationId, req.user.id, req.params.anomalyId);
  return success(res, { anomaly });
});

const generateMissing = catchAsync(async (req, res) => {
  const result = await recommendationService.generateMissingRecommendations(req.params.organizationId, req.user.id);
  return success(res, result);
});

module.exports = { generateOne, generateMissing };
