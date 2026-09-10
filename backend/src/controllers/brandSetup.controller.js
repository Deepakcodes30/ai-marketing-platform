const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const service = require('../services/brandSetup.service');

const getStatus = catchAsync(async (req, res) => {
  const status = await service.getSetupStatus(req.params.organizationId, req.user.id);
  return success(res, status);
});

module.exports = { getStatus };
