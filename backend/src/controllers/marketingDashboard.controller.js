const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const marketingDashboardService = require('../services/marketingDashboard.service');

const getDashboard = catchAsync(async (req, res) => {
  const dashboard = await marketingDashboardService.getMarketingDashboard(
    req.params.organizationId,
    req.user.id,
    req.query.days ? Number(req.query.days) : undefined,
    req.query.platform || null
  );
  return success(res, { dashboard });
});

module.exports = { getDashboard };
