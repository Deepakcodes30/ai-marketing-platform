const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const socialPostService = require('../services/socialPost.service');

const list = catchAsync(async (req, res) => {
  const posts = await socialPostService.listPosts(req.params.organizationId, req.user.id);
  return success(res, { posts });
});

const create = catchAsync(async (req, res) => {
  const post = await socialPostService.createPost(req.params.organizationId, req.user.id, req.body, req.files);
  return success(res, { post }, null, 201);
});

const createFromCalendar = catchAsync(async (req, res) => {
  const post = await socialPostService.createFromCalendarEntry(
    req.params.organizationId,
    req.user.id,
    req.params.calendarEntryId,
    req.body.socialAccountId,
    req.body.scheduledAt,
    { files: req.files, sourceType: req.body.sourceType, sourceId: req.body.sourceId }
  );
  return success(res, { post }, null, 201);
});

const createFromCaption = catchAsync(async (req, res) => {
  const post = await socialPostService.createFromCaption(
    req.params.organizationId,
    req.user.id,
    req.params.captionId,
    req.body.socialAccountId,
    req.body.scheduledAt,
    { files: req.files, sourceType: req.body.sourceType, sourceId: req.body.sourceId }
  );
  return success(res, { post }, null, 201);
});

const publishSource = catchAsync(async (req, res) => {
  const out = await socialPostService.publishFromSource(req.params.organizationId, req.user.id, req.body);
  return success(res, out, null, 201);
});

const update = catchAsync(async (req, res) => {
  const post = await socialPostService.updatePost(req.params.organizationId, req.user.id, req.params.postId, req.body, req.files);
  return success(res, { post });
});

const remove = catchAsync(async (req, res) => {
  await socialPostService.deletePost(req.params.organizationId, req.user.id, req.params.postId);
  return success(res, { message: 'Post deleted.' });
});

const approve = catchAsync(async (req, res) => {
  const post = await socialPostService.approvePost(req.params.organizationId, req.user.id, req.params.postId);
  return success(res, { post });
});

const reject = catchAsync(async (req, res) => {
  const post = await socialPostService.rejectPost(req.params.organizationId, req.user.id, req.params.postId);
  return success(res, { post });
});

const publishNow = catchAsync(async (req, res) => {
  const post = await socialPostService.publishNow(req.params.organizationId, req.user.id, req.params.postId);
  return success(res, { post });
});

const resolvePublish = catchAsync(async (req, res) => {
  const post = await socialPostService.resolvePublish(req.params.organizationId, req.user.id, req.params.postId, req.body.outcome);
  return success(res, { post });
});

module.exports = { publishSource, resolvePublish, list, create, createFromCalendar, createFromCaption, update, remove, approve, reject, publishNow };
