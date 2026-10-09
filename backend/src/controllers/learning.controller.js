const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const service = require('../services/learning.service');

const org = (req) => req.params.organizationId;

const ledger = catchAsync(async (req, res) => success(res, await service.listLearnings(org(req), req.user.id, req.query)));
const refresh = catchAsync(async (req, res) => success(res, await service.refreshLedger(org(req), req.user.id)));
const assessCampaigns = catchAsync(async (req, res) => {
  const opts = { adAccountId: req.body.adAccountId };
  const platform = req.body.platform || 'google';
  success(res, platform === 'meta' ? await service.assessMetaCampaigns(org(req), req.user.id, opts) : await service.assessGoogleCampaigns(org(req), req.user.id, opts));
});
const scorecard = catchAsync(async (req, res) => success(res, await service.getScorecard(org(req), req.user.id)));
const applications = catchAsync(async (req, res) => success(res, await service.getApplications(org(req), req.user.id, { targetType: req.query.targetType, targetId: Number(req.query.targetId) })));

const retryProvenance = catchAsync(async (req, res) => success(res, await service.retryProvenance(org(req), req.user.id, { targetType: req.body.targetType, targetId: req.body.targetId })));

module.exports = { ledger, refresh, assessCampaigns, scorecard, applications, retryProvenance };
