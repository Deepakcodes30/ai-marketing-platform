const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const homeDashboardService = require('../services/homeDashboard.service');

const getSummary = catchAsync(async (req, res) => {
  const summary = await homeDashboardService.getHomeSummary(req.params.organizationId, req.user.id);
  return success(res, { summary });
});

const getChecklist = catchAsync(async (req, res) => {
  const checklist = await homeDashboardService.getSetupChecklist(req.params.organizationId, req.user.id);
  return success(res, { checklist });
});

module.exports = { getSummary, getChecklist };
