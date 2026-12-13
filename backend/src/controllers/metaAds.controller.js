const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const metaAdsService = require('../services/metaAds.service');
const env = require('../config/env');

const getConnectUrl = catchAsync(async (req, res) => {
  const url = await metaAdsService.buildAuthUrl(req.params.organizationId, req.user.id);
  return success(res, { url });
});

// Public - Meta calls this directly, not the logged-in browser session.
const callback = catchAsync(async (req, res) => {
  const { code, state, error } = req.query;
  if (error) {
    return res.redirect(`${env.clientUrl}/ads/campaigns?view=manage&platform=meta&error=${encodeURIComponent(error)}`);
  }
  try {
    const connected = await metaAdsService.handleCallback(code, state);
    const notice = connected && connected.limitNotice ? `&notice=${encodeURIComponent(connected.limitNotice)}` : '';
    return res.redirect(`${env.clientUrl}/ads/campaigns?view=manage&platform=meta&connected=1${notice}`);
  } catch (err) {
    return res.redirect(`${env.clientUrl}/ads/campaigns?view=manage&platform=meta&error=${encodeURIComponent(err.message)}`);
  }
});

const list = catchAsync(async (req, res) => {
  const adAccounts = await metaAdsService.listAdAccounts(req.params.organizationId, req.user.id);
  return success(res, { adAccounts });
});

const disconnect = catchAsync(async (req, res) => {
  const adAccount = await metaAdsService.disconnectAdAccount(req.params.organizationId, req.user.id, req.params.adAccountId);
  return success(res, { adAccount });
});

const listPixels = catchAsync(async (req, res) => {
  const pixels = await metaAdsService.listAvailablePixels(req.params.organizationId, req.user.id, req.params.adAccountId);
  return success(res, { pixels });
});

const setPrimaryPixel = catchAsync(async (req, res) => {
  const adAccount = await metaAdsService.setPrimaryPixel(req.params.organizationId, req.user.id, req.params.adAccountId, req.body.pixelId);
  return success(res, { adAccount });
});

const syncNow = catchAsync(async (req, res) => {
  const result = await metaAdsService.syncNow(req.params.organizationId, req.user.id);
  return success(res, result);
});

const listCampaigns = catchAsync(async (req, res) => {
  const campaigns = await metaAdsService.listCampaigns(req.params.organizationId, req.user.id);
  return success(res, { campaigns });
});

const getCampaign = catchAsync(async (req, res) => {
  const campaign = await metaAdsService.getCampaignDetail(req.params.organizationId, req.user.id, req.params.campaignId);
  return success(res, { campaign });
});

const getCampaignMonitoring = catchAsync(async (req, res) => {
  const monitoring = await metaAdsService.getCampaignMonitoring(
    req.params.organizationId,
    req.user.id,
    req.params.campaignId,
    req.query.days ? Number(req.query.days) : undefined
  );
  return success(res, { monitoring });
});

const listAudiences = catchAsync(async (req, res) => {
  const audiences = await metaAdsService.listAudiences(req.params.organizationId, req.user.id);
  return success(res, { audiences });
});

const getDashboard = catchAsync(async (req, res) => {
  const summary = await metaAdsService.getDashboardSummary(req.params.organizationId, req.user.id);
  return success(res, { summary });
});

const getSpendTrend = catchAsync(async (req, res) => {
  const trend = await metaAdsService.getSpendTrend(req.params.organizationId, req.user.id, req.query.days);
  return success(res, { trend });
});

module.exports = { getConnectUrl, callback, list, disconnect, listPixels, setPrimaryPixel, syncNow, listCampaigns, getCampaign, getCampaignMonitoring, listAudiences, getDashboard, getSpendTrend };
