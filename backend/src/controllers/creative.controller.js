const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const creativeGeneration = require('../services/creativeGeneration.service');

const list = catchAsync(async (req, res) => {
  const creatives = await creativeGeneration.listCreatives(req.params.organizationId, req.user.id);
  return success(res, { creatives });
});

const generate = catchAsync(async (req, res) => {
  const data = { ...req.body, includeLogo: req.body.includeLogo !== 'false' };
  const creative = await creativeGeneration.generateCreative(
    req.params.organizationId,
    req.user.id,
    data,
    req.files
  );
  return success(res, { creative }, null, 201);
});

const remove = catchAsync(async (req, res) => {
  await creativeGeneration.deleteCreative(req.params.organizationId, req.user.id, req.params.creativeId);
  return success(res, { message: 'Creative deleted.' });
});

module.exports = { list, generate, remove };
