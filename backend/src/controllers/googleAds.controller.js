const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const googleAdsService = require('../services/googleAds.service');
const env = require('../config/env');

const getConnectUrl = catchAsync(async (req, res) => {
  const url = await googleAdsService.buildAuthUrl(req.params.organizationId, req.user.id);
  return success(res, { url });
});

// Public - Google calls this directly, not the logged-in browser session,
// protected by the same signed-state pattern as Meta's callback.
const callback = catchAsync(async (req, res) => {
  const { code, state, error } = req.query;
  if (error) {
    return res.redirect(`${env.clientUrl}/ads/campaigns?view=manage&platform=google&error=${encodeURIComponent(error)}`);
  }
  try {
    const connected = await googleAdsService.handleCallback(code, state);
    const notice = connected && connected.limitNotice ? `&notice=${encodeURIComponent(connected.limitNotice)}` : '';
    return res.redirect(`${env.clientUrl}/ads/campaigns?view=manage&platform=google&connected=1${notice}`);
  } catch (err) {
    return res.redirect(`${env.clientUrl}/ads/campaigns?view=manage&platform=google&error=${encodeURIComponent(err.message)}`);
  }
});

const list = catchAsync(async (req, res) => {
  const adAccounts = await googleAdsService.listAdAccounts(req.params.organizationId, req.user.id);
  return success(res, { adAccounts });
});

const disconnect = catchAsync(async (req, res) => {
  const adAccount = await googleAdsService.disconnectAdAccount(req.params.organizationId, req.user.id, req.params.adAccountId);
  return success(res, { adAccount });
});

const syncNow = catchAsync(async (req, res) => {
  const result = await googleAdsService.syncNow(req.params.organizationId, req.user.id);
  return success(res, result);
});

const getDashboard = catchAsync(async (req, res) => {
  const summary = await googleAdsService.getGoogleDashboardSummary(req.params.organizationId, req.user.id);
  return success(res, { summary });
});

const getSpendTrend = catchAsync(async (req, res) => {
  const trend = await googleAdsService.getGoogleSpendTrend(req.params.organizationId, req.user.id, req.query.days);
  return success(res, { trend });
});

const listCampaigns = catchAsync(async (req, res) => {
  const campaigns = await googleAdsService.listCampaigns(req.params.organizationId, req.user.id);
  return success(res, { campaigns });
});

const listCampaignAdGroups = catchAsync(async (req, res) => {
  const adGroups = await googleAdsService.listCampaignAdGroups(req.params.organizationId, req.user.id, req.params.campaignId);
  return success(res, { adGroups });
});

module.exports = { getDashboard, getSpendTrend, listCampaignAdGroups, getConnectUrl, callback, list, disconnect, syncNow, listCampaigns };
