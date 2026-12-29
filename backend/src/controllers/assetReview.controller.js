const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const service = require('../services/assetApproval.service');

const ids = (req) => [Number(req.params.organizationId), req.user.id, Number(req.params.versionId)];

module.exports = {
  held: catchAsync(async (req, res) => success(res, { posts: await service.heldPosts(Number(req.params.organizationId), req.user.id) })),
  list: catchAsync(async (req, res) => success(res, { assets: await service.list(Number(req.params.organizationId), req.user.id, req.query.sourceType, Number(req.query.sourceId)) })),
  approve: catchAsync(async (req, res) => success(res, { asset: await service.approve(...ids(req)) })),
  withdraw: catchAsync(async (req, res) => success(res, { asset: await service.withdraw(...ids(req)) })),
  retry: catchAsync(async (req, res) => success(res, { asset: await service.retryReview(...ids(req)) })),
  history: catchAsync(async (req, res) => success(res, { history: await service.history(...ids(req)) })),
};
