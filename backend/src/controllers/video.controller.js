const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const videoGeneration = require('../services/videoGeneration.service');

const list = catchAsync(async (req, res) => {
  const videos = await videoGeneration.listVideos(req.params.organizationId, req.user.id);
  return success(res, { videos });
});

const spendSummary = catchAsync(async (req, res) => {
  const summary = await videoGeneration.getReelSpendSummary(req.params.organizationId, req.user.id);
  return success(res, summary);
});

const generate = catchAsync(async (req, res) => {
  const musicFile = req.files?.[0];
  const video = await videoGeneration.generateVideo(req.params.organizationId, req.user.id, req.body, musicFile);
  return success(res, { video }, null, 201);
});

const remove = catchAsync(async (req, res) => {
  await videoGeneration.deleteVideo(req.params.organizationId, req.user.id, req.params.videoId);
  return success(res, { message: 'Video deleted.' });
});

module.exports = { list, spendSummary, generate, remove };
