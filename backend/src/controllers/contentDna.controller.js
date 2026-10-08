const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const contentDna = require('../services/contentDna');

const org = (req) => req.params.organizationId;

const overview = catchAsync(async (req, res) => success(res, await contentDna.overview(org(req), req.user.id)));
const posts = catchAsync(async (req, res) => success(res, await contentDna.listPosts(org(req), req.user.id, { limit: req.query.limit })));
const refresh = catchAsync(async (req, res) => success(res, await contentDna.refresh(org(req), req.user.id)));

const importHistory = catchAsync(async (req, res) => success(res, await contentDna.importAndLearn(org(req), req.user.id, req.body)));

module.exports = { overview, posts, refresh, importHistory };
