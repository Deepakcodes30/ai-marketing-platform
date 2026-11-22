const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const selection = require('../services/adAssetSelection.service');

const list = catchAsync(async (req, res) => success(res, { assets: await selection.listStatuses(req.params.organizationId, req.user.id, req.query) }));
const setApproval = catchAsync(async (req, res) => {
  const asset = await selection.setApproval(req.params.organizationId, req.user.id, req.params.assetType, req.params.assetId, req.body.status);
  return success(res, { asset });
});

module.exports = { list, setApproval };
