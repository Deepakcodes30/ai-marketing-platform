const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const service = require('../services/contentBatch.service');

const generate = catchAsync(async (req, res) => {
  const batch = await service.generateBatch(req.params.organizationId, req.user.id, req.body);
  return success(res, { batch }, null, 201);
});

const retryItem = catchAsync(async (req, res) => {
  const item = await service.retryItem(req.params.organizationId, req.user.id, req.params.itemId);
  return success(res, { item });
});

const list = catchAsync(async (req, res) => {
  const batches = await service.listBatches(req.params.organizationId, req.user.id);
  return success(res, { batches });
});

const getOne = catchAsync(async (req, res) => {
  const batch = await service.getBatch(req.params.organizationId, req.user.id, req.params.batchId);
  return success(res, { batch });
});

const regenerateHook = catchAsync(async (req, res) => {
  const item = await service.regenerateHook(req.params.organizationId, req.user.id, req.params.itemId);
  return success(res, { item });
});

const regenerateCaptions = catchAsync(async (req, res) => {
  const item = await service.regenerateCaptions(req.params.organizationId, req.user.id, req.params.itemId);
  return success(res, { item });
});

const regenerateCreative = catchAsync(async (req, res) => {
  const item = await service.regenerateCreative(req.params.organizationId, req.user.id, req.params.itemId);
  return success(res, { item });
});

const regenerateVideo = catchAsync(async (req, res) => {
  const item = await service.regenerateVideo(req.params.organizationId, req.user.id, req.params.itemId, req.body);
  return success(res, { item });
});

const regenerateCarousel = catchAsync(async (req, res) => {
  const item = await service.regenerateCarousel(req.params.organizationId, req.user.id, req.params.itemId);
  return success(res, { item });
});

const switchContentType = catchAsync(async (req, res) => {
  const item = await service.switchContentType(req.params.organizationId, req.user.id, req.params.itemId, req.body);
  return success(res, { item });
});

const regenerateAudio = catchAsync(async (req, res) => {
  const item = await service.regenerateAudioSuggestion(req.params.organizationId, req.user.id, req.params.itemId);
  return success(res, { item });
});

const approveAndSchedule = catchAsync(async (req, res) => {
  const result = await service.approveAndSchedule(req.params.organizationId, req.user.id, req.params.itemId, req.body);
  return success(res, result);
});

const pause = catchAsync(async (req, res) => {
  const batch = await service.pauseBatch(req.params.organizationId, req.user.id, req.params.batchId);
  return success(res, { batch });
});

const resume = catchAsync(async (req, res) => {
  const batch = await service.resumeBatch(req.params.organizationId, req.user.id, req.params.batchId);
  return success(res, { batch });
});

const remove = catchAsync(async (req, res) => {
  const result = await service.deleteBatch(req.params.organizationId, req.user.id, req.params.batchId);
  return success(res, result);
});

const readyItems = catchAsync(async (req, res) => {
  const items = await service.listReadyItems(req.params.organizationId, req.user.id);
  return success(res, { items });
});

const autoSchedule = catchAsync(async (req, res) => {
  const result = await service.autoScheduleBatch(req.params.organizationId, req.user.id, req.params.batchId, req.body);
  return success(res, result);
});

module.exports = { pause, resume, remove, readyItems, generate, retryItem, list, getOne, regenerateHook, regenerateCaptions, regenerateCreative, regenerateVideo, regenerateCarousel, switchContentType, regenerateAudio, approveAndSchedule, autoSchedule };
