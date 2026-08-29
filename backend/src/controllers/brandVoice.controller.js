const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const brandVoiceService = require('../services/brandVoice.service');

const get = catchAsync(async (req, res) => {
  const profile = await brandVoiceService.getBrandVoice(req.params.organizationId, req.user.id);
  return success(res, { profile });
});

const upsert = catchAsync(async (req, res) => {
  const profile = await brandVoiceService.upsertBrandVoice(req.params.organizationId, req.user.id, req.body);
  return success(res, { profile });
});

const generate = catchAsync(async (req, res) => {
  const profile = await brandVoiceService.generateBrandVoice(req.params.organizationId, req.user.id);
  return success(res, { profile });
});

module.exports = { get, upsert, generate };
