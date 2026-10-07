const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const service = require('../services/googleIntelligence.service');

const org = (req) => req.params.organizationId;

const overview = catchAsync(async (req, res) => success(res, await service.getOverview(org(req), req.user.id, { adAccountId: Number(req.query.adAccountId) })));
const searchTerms = catchAsync(async (req, res) => success(res, await service.listSearchTerms(org(req), req.user.id, { adAccountId: Number(req.query.adAccountId), cls: req.query.class, limit: req.query.limit })));
const creatives = catchAsync(async (req, res) => success(res, await service.getCreativeIntelligence(org(req), req.user.id, { adAccountId: Number(req.query.adAccountId) })));
const sync = catchAsync(async (req, res) => success(res, await service.syncReportingNow(org(req), req.user.id, { adAccountId: req.body.adAccountId })));
const generate = catchAsync(async (req, res) => success(res, await service.generateProposals(org(req), req.user.id, { adAccountId: req.body.adAccountId })));
const list = catchAsync(async (req, res) => success(res, await service.listProposals(org(req), req.user.id, { adAccountId: req.query.adAccountId ? Number(req.query.adAccountId) : undefined, status: req.query.status, type: req.query.type })));
const apply = catchAsync(async (req, res) => success(res, { proposal: await service.applyProposal(org(req), req.user.id, req.params.proposalId) }));
const dismiss = catchAsync(async (req, res) => success(res, { proposal: await service.dismissProposal(org(req), req.user.id, req.params.proposalId) }));

module.exports = { overview, searchTerms, creatives, sync, generate, list, apply, dismiss };
