const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const external = require('../services/contentMemory/external');

const importPosts = catchAsync(async (req, res) => success(res, await external.importPosts(req.params.organizationId, req.user.id, req.body.posts), null, 201));
const list = catchAsync(async (req, res) => success(res, { posts: await external.list(req.params.organizationId, req.user.id, req.query) }));
const remove = catchAsync(async (req, res) => { await external.remove(req.params.organizationId, req.user.id, req.params.postId); return success(res, { deleted: true }); });
const sync = catchAsync(async (req, res) => success(res, await external.sync(req.params.organizationId, req.user.id)));

module.exports = { importPosts, list, remove, sync };
