const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const creativeIntelligenceService = require('../services/creativeIntelligence.service');

const analyzeOne = catchAsync(async (req, res) => {
  const analysis = await creativeIntelligenceService.analyzeAd(req.params.organizationId, req.user.id, req.params.adId);
  return success(res, { analysis });
});

const analyzeAll = catchAsync(async (req, res) => {
  const result = await creativeIntelligenceService.analyzeAllUnanalyzed(req.params.organizationId, req.user.id);
  return success(res, result);
});

const getReport = catchAsync(async (req, res) => {
  const rows = await creativeIntelligenceService.getPerformanceReport(req.params.organizationId, req.user.id);
  return success(res, { rows });
});

module.exports = { analyzeOne, analyzeAll, getReport };
