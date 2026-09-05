const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const weeklyReportService = require('../services/weeklyReport.service');

const generate = catchAsync(async (req, res) => {
  const report = await weeklyReportService.generateReport(req.params.organizationId, req.user.id);
  return success(res, { report }, null, 201);
});

const list = catchAsync(async (req, res) => {
  const reports = await weeklyReportService.listReports(req.params.organizationId, req.user.id);
  return success(res, { reports });
});

module.exports = { generate, list };
