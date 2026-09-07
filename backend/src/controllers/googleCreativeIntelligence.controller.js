const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const service = require('../services/googleCreativeIntelligence.service');

const analyzeOne = catchAsync(async (req, res) => {
  const analysis = await service.analyzeAd(req.params.organizationId, req.user.id, req.params.googleAdId);
  return success(res, { analysis });
});

const analyzeAll = catchAsync(async (req, res) => {
  const result = await service.analyzeAllUnanalyzed(req.params.organizationId, req.user.id);
  return success(res, result);
});

const getReport = catchAsync(async (req, res) => {
  const rows = await service.getPerformanceReport(req.params.organizationId, req.user.id);
  return success(res, { rows });
});

const generateDna = catchAsync(async (req, res) => {
  const report = await service.generateReport(req.params.organizationId, req.user.id);
  return success(res, { report }, null, 201);
});

const listDna = catchAsync(async (req, res) => {
  const reports = await service.listReports(req.params.organizationId, req.user.id);
  return success(res, { reports });
});

module.exports = { analyzeOne, analyzeAll, getReport, generateDna, listDna };
