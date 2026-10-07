const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const anomalyDetectionService = require('../services/anomalyDetection.service');
const optimizationReviewService = require('../services/optimizationReview.service');

const detectAll = catchAsync(async (req, res) => {
  const result = await anomalyDetectionService.detectAllForOrganization(req.params.organizationId, req.user.id);
  return success(res, result);
});

const listReviews = catchAsync(async (req, res) => {
  const result = await optimizationReviewService.listReviews(req.params.organizationId, req.user.id);
  return success(res, result);
});

const list = catchAsync(async (req, res) => {
  const anomalies = await anomalyDetectionService.listActiveAnomalies(req.params.organizationId, req.user.id);
  return success(res, { anomalies });
});

const dismiss = catchAsync(async (req, res) => {
  const anomaly = await anomalyDetectionService.dismissAnomaly(req.params.organizationId, req.user.id, req.params.anomalyId);
  return success(res, { anomaly });
});

module.exports = { listReviews, detectAll, list, dismiss };
