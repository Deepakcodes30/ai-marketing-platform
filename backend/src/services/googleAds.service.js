const { logHttpError } = require('../utils/httpErrorLog.util');
const axios = require('axios');
const { Op } = require('sequelize');
const {
  GoogleAdAccount,
  GoogleCampaign,
  GoogleAdGroup,
  GoogleAd,
  GoogleAdInsight,
  GoogleCampaignDailyInsight,
  GoogleAssetGroup,
} = require('../models');
const { syncAssetGroupsForCampaign } = require('./googleAssetGroupSync.service');
const { syncGranularReporting } = require('./googleReportingSync.service');
const { assertMembership } = require('./organizationAccess.service');
const entitlements = require('./entitlements.service');
const { googleAdsHeaders } = require('../utils/googleAdsHeaders.util');
const { isGoogleRevokedTokenError } = require('../utils/googleErrors.util');
const { encrypt, decrypt } = require('../utils/tokenEncryption.util');
const { signState, verifyState } = require('../utils/oauthState.util'); // shared with Meta - genuinely provider-agnostic
const env = require('../config/env');
const { syncGoogleDailyInsights } = require('./googleDailySync.service');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const ADS_API_BASE = `https://googleads.googleapis.com/${env.google.adsApiVersion}`;
const OAUTH_BASE = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_BASE = 'https://oauth2.googleapis.com/token';
// Google reports spend/budgets in micros - 1,000,000 micros = 1 unit of
// the account's currency. This is a genuinely different convention from
// Meta's smallest-currency-unit approach (100 = 1 unit for most
// currencies) - mixing these up would misreport spend by 10,000x.
const MICROS_PER_UNIT = 1_000_000;
const microsToUnits = (micros) => (micros != null ? Number(micros) / MICROS_PER_UNIT : null);

const buildAuthUrl = async (organizationId, userId) => {
  // Without this a stranger could start a connection that attaches THEIR ad account to someone else's workspace.
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const state = await signState({ organizationId, userId });
  const params = new URLSearchParams({
    client_id: env.google.adsClientId,
    redirect_uri: env.google.adsRedirectUri,
    response_type: 'code',
    scope: 'https://www.googleapis.com/auth/adwords',
    state,
    // Required to receive a refresh token at all - Google only issues one
    // on the first consent unless prompt=consent forces it every time,
    // which matters for reconnect flows just like Meta's rerequest.
    access_type: 'offline',
    prompt: 'consent',
  });
  return `${OAUTH_BASE}?${params.toString()}`;
};

const exchangeCodeForTokens = async (code) => {
  const response = await axios.post(TOKEN_BASE, null, {
    params: {
      client_id: env.google.adsClientId,
      client_secret: env.google.adsClientSecret,
      code,
      grant_type: 'authorization_code',
      redirect_uri: env.google.adsRedirectUri,
    },
  });
  return response.data; // { access_token, refresh_token, expires_in, ... }
};

// Unlike Meta's longer-lived token (reused directly for weeks), Google
// Ads access tokens expire in about an hour - every real sync run needs
// a fresh one exchanged from the stored refresh token first.
const getAccessToken = async (refreshToken) => {
  const response = await axios.post(TOKEN_BASE, null, {
    params: {
      client_id: env.google.adsClientId,
      client_secret: env.google.adsClientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    },
  });
  return response.data.access_token;
};

const authHeaders = googleAdsHeaders;

const handleCallback = async (code, state) => {
  const { organizationId, userId } = await verifyState(state);
  // The person may have been removed (or demoted) since they started; the link must not outlive their access.
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const tokens = await exchangeCodeForTokens(code);
  if (!tokens.refresh_token) {
    throw new AppError(
      'Google did not return a refresh token - this usually means the account already granted access before. Revoke access at myaccount.google.com/permissions and reconnect.',
      400,
      'VALIDATION_ERROR'
    );
  }

  const accessibleResponse = await axios.get(`${ADS_API_BASE}/customers:listAccessibleCustomers`, {
    headers: authHeaders(tokens.access_token),
  });
  const resourceNames = accessibleResponse.data.resourceNames || [];
  if (resourceNames.length === 0) {
    throw new AppError('Connected to Google, but no accessible Google Ads accounts were found for this login.', 400, 'VALIDATION_ERROR');
  }

  const encryptedRefreshToken = encrypt(tokens.refresh_token);

  // Everything the login can reach: the accounts it opens DIRECTLY, plus the client accounts under any manager (MCC) account it opens. Google's list of accessible
  // customers holds only the direct ones, so a client reachable only through a manager would never show up (or would be refused) without this step. A client reached
  // through a manager is stored with that manager's id, which is then sent as the login-customer-id header on every call for it.
  const toConnect = new Map(); // customerId -> { info, loginCustomerId }
  const managers = [];
  for (const resourceName of resourceNames) {
    const customerId = resourceName.split('/')[1]; // "customers/1234567890" -> "1234567890"

    let accountInfo = { descriptiveName: null, currencyCode: null, timeZone: null };
    let isManager = false;
    try {
      const infoResponse = await axios.post(
        `${ADS_API_BASE}/customers/${customerId}/googleAds:search`,
        { query: 'SELECT customer.descriptive_name, customer.currency_code, customer.time_zone, customer.manager FROM customer LIMIT 1' },
        { headers: authHeaders(tokens.access_token) }
      );
      const row = infoResponse.data.results?.[0]?.customer;
      if (row) {
        accountInfo = { descriptiveName: row.descriptiveName, currencyCode: row.currencyCode, timeZone: row.timeZone };
        isManager = row.manager === true;
      }
    } catch (err) {
      // A manager (MCC) account or one with restricted access can fail
      // this lookup independently of the account being genuinely
      // connectable - log and continue with null metadata rather than
      // aborting the whole connection.
      logHttpError(`[googleAds] could not fetch account info for ${customerId}:`, err);
    }
    toConnect.set(customerId, { info: accountInfo, loginCustomerId: null });
    if (isManager) managers.push(customerId);
  }

  for (const managerId of managers) {
    try {
      const clientsResponse = await axios.post(
        `${ADS_API_BASE}/customers/${managerId}/googleAds:search`,
        { query: 'SELECT customer_client.id, customer_client.descriptive_name, customer_client.currency_code, customer_client.time_zone, customer_client.manager, customer_client.status FROM customer_client WHERE customer_client.level > 0' },
        { headers: authHeaders(tokens.access_token, managerId) }
      );
      for (const r of clientsResponse.data.results || []) {
        const c = r.customerClient;
        if (!c || c.manager === true || String(c.status || 'ENABLED').toUpperCase() !== 'ENABLED') continue; // campaigns live in client accounts, and a cancelled one cannot be used
        const clientId = String(c.id);
        if (toConnect.has(clientId)) continue; // already opened directly: no manager needed
        toConnect.set(clientId, { info: { descriptiveName: c.descriptiveName || null, currencyCode: c.currencyCode || null, timeZone: c.timeZone || null }, loginCustomerId: managerId });
      }
    } catch (err) {
      logHttpError(`[googleAds] could not list the client accounts under manager ${managerId}:`, err);
    }
  }

  const { connected, skipped, limit } = await entitlements.connectWithinLimit(organizationId, [...toConnect.entries()], {
    consumes: async ([customerId]) => (await GoogleAdAccount.findOne({ where: { organizationId, googleCustomerId: customerId }, attributes: ['status'] }))?.status !== 'connected',
    connect: async ([customerId, { info: accountInfo, loginCustomerId }]) => {
      const [account] = await GoogleAdAccount.findOrCreate({
        where: { organizationId, googleCustomerId: customerId },
        defaults: {
          organizationId,
          googleCustomerId: customerId,
          name: accountInfo.descriptiveName,
          currencyCode: accountInfo.currencyCode,
          timeZone: accountInfo.timeZone,
          refreshToken: encryptedRefreshToken,
          connectedByUserId: userId,
          status: 'connected',
          loginCustomerId,
        },
      });
      await account.update({
        refreshToken: encryptedRefreshToken,
        status: 'connected',
        name: accountInfo.descriptiveName,
        currencyCode: accountInfo.currencyCode,
        timeZone: accountInfo.timeZone,
        loginCustomerId,
      });
      return account;
    },
  });
  connected.limitNotice = entitlements.adAccountNotice(skipped, limit);

  return connected;
};

const listAdAccounts = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return GoogleAdAccount.findAll({ where: { organizationId }, order: [['createdAt', 'DESC']] });
};

const disconnectAdAccount = async (organizationId, userId, adAccountId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const account = await GoogleAdAccount.findOne({ where: { id: adAccountId, organizationId } });
  if (!account) throw new AppError('Ad account not found.', 404, 'NOT_FOUND');
  await account.update({ status: 'revoked' });
  return account;
};

const hasInsightSnapshotToday = async (campaignId) => {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const existing = await GoogleAdInsight.findOne({ where: { campaignId, syncedAt: { [Op.gte]: startOfToday } } });
  return !!existing;
};

// Pulls campaigns, ad groups, ads, and a 30-day insights snapshot for one
// connected account - real, separate GAQL queries per resource level,
// same reasoning as Meta's sync (a Google Ads account doesn't return its
// full tree in one call either). Insight snapshots throttled to once per
// day per campaign, same reasoning as Meta's Step 31 throttle.

const syncAdAccount = async (account) => {
  const accessToken = await getAccessToken(decrypt(account.refreshToken));
  const headers = authHeaders(accessToken, account.loginCustomerId);
  let campaignCount = 0;

  const campaignsResponse = await axios.post(
    `${ADS_API_BASE}/customers/${account.googleCustomerId}/googleAds:search`,
    {
      query: `SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, campaign_budget.amount_micros, campaign_budget.resource_name FROM campaign WHERE campaign.status != 'REMOVED'`,
    },
    { headers }
  );

  for (const row of campaignsResponse.data.results || []) {
    const c = row.campaign;
    const budget = row.campaignBudget;
    const [campaign] = await GoogleCampaign.findOrCreate({
      where: { adAccountId: account.id, googleCampaignId: String(c.id) },
      defaults: { organizationId: account.organizationId, adAccountId: account.id, googleCampaignId: String(c.id) },
    });
    await campaign.update({
      name: c.name,
      status: c.status,
      advertisingChannelType: c.advertisingChannelType,
      dailyBudget: microsToUnits(budget?.amountMicros),
      googleBudgetId: budget?.resourceName || null,
      lastSyncedAt: new Date(),
    });
    campaignCount++;

    // Performance Max has no ad groups or ads, so everything below this block finds nothing for it. Its
    // reporting lives at the asset group - non-fatal, like the insights fetch: a failure here must not stop
    // the rest of the account from syncing.
    if (c.advertisingChannelType === 'PERFORMANCE_MAX') {
      try {
        await syncAssetGroupsForCampaign({
          post: (body) => axios.post(`${ADS_API_BASE}/customers/${account.googleCustomerId}/googleAds:search`, body, { headers }).then((r) => r.data),
          organizationId: account.organizationId,
          campaign,
        });
      } catch (err) {
        logHttpError(`[googleAds] asset group sync failed for campaign ${c.id}:`, err);
      }
    }

    const adGroupsResponse = await axios.post(
      `${ADS_API_BASE}/customers/${account.googleCustomerId}/googleAds:search`,
      { query: `SELECT ad_group.id, ad_group.name, ad_group.status FROM ad_group WHERE campaign.id = ${c.id} AND ad_group.status != 'REMOVED'` },
      { headers }
    );
    for (const agRow of adGroupsResponse.data.results || []) {
      const ag = agRow.adGroup;
      const [adGroup] = await GoogleAdGroup.findOrCreate({
        where: { campaignId: campaign.id, googleAdGroupId: String(ag.id) },
        defaults: { organizationId: account.organizationId, campaignId: campaign.id, googleAdGroupId: String(ag.id) },
      });
      await adGroup.update({ name: ag.name, status: ag.status, lastSyncedAt: new Date() });

      const adsResponse = await axios.post(
        `${ADS_API_BASE}/customers/${account.googleCustomerId}/googleAds:search`,
        {
          query: `SELECT ad_group_ad.ad.id, ad_group_ad.ad.name, ad_group_ad.status, ad_group_ad.ad.responsive_search_ad.headlines, ad_group_ad.ad.responsive_search_ad.descriptions, ad_group_ad.ad.final_urls FROM ad_group_ad WHERE ad_group.id = ${ag.id} AND ad_group_ad.status != 'REMOVED'`,
        },
        { headers }
      );
      for (const adRow of adsResponse.data.results || []) {
        const ad = adRow.adGroupAd.ad;
        const [adRecord] = await GoogleAd.findOrCreate({
          where: { adGroupId: adGroup.id, googleAdId: String(ad.id) },
          defaults: { organizationId: account.organizationId, adGroupId: adGroup.id, googleAdId: String(ad.id) },
        });
        await adRecord.update({
          name: ad.name,
          status: adRow.adGroupAd.status,
          headlines: (ad.responsiveSearchAd?.headlines || []).map((h) => h.text),
          descriptions: (ad.responsiveSearchAd?.descriptions || []).map((d) => d.text),
          finalUrl: ad.finalUrls?.[0] || null,
          lastSyncedAt: new Date(),
        });
      }
    }

    try {
      if (!(await hasInsightSnapshotToday(campaign.id))) {
        const insightsResponse = await axios.post(
          `${ADS_API_BASE}/customers/${account.googleCustomerId}/googleAds:search`,
          {
            query: `SELECT metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.ctr, metrics.average_cpc, metrics.conversions, metrics.conversions_value FROM campaign WHERE campaign.id = ${c.id} AND segments.date DURING LAST_30_DAYS`,
          },
          { headers }
        );
        const metrics = insightsResponse.data.results?.[0]?.metrics;
        if (metrics) {
          await GoogleAdInsight.create({
            campaignId: campaign.id,
            spend: microsToUnits(metrics.costMicros) || 0,
            impressions: metrics.impressions || 0,
            clicks: metrics.clicks || 0,
            ctr: metrics.ctr ? Number(metrics.ctr) * 100 : 0, // Google returns CTR as a fraction (0.05), not a percent like Meta (5.0) - normalized here for a consistent comparison across platforms
            cpc: microsToUnits(metrics.averageCpc),
            conversions: Math.round(Number(metrics.conversions || 0)),
            conversionsValue: Number(metrics.conversionsValue || 0),
            syncedAt: new Date(),
          });
        }
      }
    } catch (err) {
      logHttpError(`[googleAds] insights fetch failed for campaign ${c.id}:`, err);
    }
  }

  // true day-by-day campaign results (never throws)
  await syncGoogleDailyInsights({ post: (body) => axios.post(`${ADS_API_BASE}/customers/${account.googleCustomerId}/googleAds:search`, body, { headers }).then((r) => r.data), account });

  // Per-ad, per-asset, search-term and landing-page performance for the account - the granular data the intelligence is built on. Daily-throttled, and it
  // never throws: a failure here must not stop the account from being marked synced.
  try {
    await syncGranularReporting({
      post: (body) => axios.post(`${ADS_API_BASE}/customers/${account.googleCustomerId}/googleAds:search`, body, { headers }).then((r) => r.data),
      account,
    });
  } catch (err) {
    logHttpError(`[googleAds] granular reporting failed for ad account ${account.id}:`, err);
  }

  await account.update({ lastSyncedAt: new Date() });
  return campaignCount;
};

const syncNow = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const accounts = await GoogleAdAccount.unscoped().findAll({ where: { organizationId, status: 'connected' } });
  let totalCampaigns = 0;
  for (const account of accounts) {
    try {
      totalCampaigns += await syncAdAccount(account);
    } catch (err) {
      logHttpError(`[googleAds] sync failed for ad account ${account.id}:`, err);
      if (isGoogleRevokedTokenError(err)) await account.update({ status: 'revoked' });
    }
  }
  return { accountsSynced: accounts.length, campaignsFound: totalCampaigns };
};

const syncAllAdAccounts = async () => {
  const accounts = await GoogleAdAccount.unscoped().findAll({ where: { status: 'connected', ...await require('./accountStatus.service').activeOnly() } });
  let synced = 0;
  for (const account of accounts) {
    try {
      await syncAdAccount(account);
      synced++;
    } catch (err) {
      logHttpError(`[googleAds] scheduled sync failed for ad account ${account.id}:`, err);
      if (isGoogleRevokedTokenError(err)) await account.update({ status: 'revoked' });
    }
  }
  return synced;
};

// Ad groups and their ads for one campaign, so an experiment can pick ads that share an ad group.
const listCampaignAdGroups = async (organizationId, userId, campaignId) => {
  await assertMembership(organizationId, userId);
  const campaign = await GoogleCampaign.findOne({ where: { id: campaignId, organizationId } });
  if (!campaign) throw new AppError('Campaign not found.', 404, 'NOT_FOUND');
  const groups = await GoogleAdGroup.findAll({ where: { campaignId: campaign.id }, order: [['id', 'ASC']] });
  const ads = groups.length ? await GoogleAd.findAll({ where: { adGroupId: groups.map((g) => g.id), organizationId }, order: [['id', 'ASC']] }) : [];
  return groups.map((g) => ({
    id: g.id,
    name: g.name,
    ads: ads.filter((a) => a.adGroupId === g.id).map((a) => ({ id: a.id, name: a.name || (Array.isArray(a.headlines) && a.headlines[0]) || `Ad ${a.googleAdId}`, status: a.status })),
  }));
};

const listCampaigns = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return GoogleCampaign.findAll({
    where: { organizationId },
    include: [
      { model: GoogleAdAccount, as: 'adAccount', attributes: ['id', 'name', 'currencyCode'] },
      { model: GoogleAdInsight, as: 'insights', separate: true, order: [['syncedAt', 'DESC']], limit: 1 },
      { model: GoogleAssetGroup, as: 'assetGroups', separate: true, order: [['spend', 'DESC']] },
    ],
    order: [['createdAt', 'DESC']],
  });
};

// Matches getDashboardSummary's exact shape in metaAds.service.js so the
// two can be combined or compared directly - reach/frequency are
// genuinely not meaningful for Search campaigns the way they are for
// Meta's feed placements, so they're honestly null here, not a fabricated 0.
const getGoogleDashboardSummary = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);

  const campaigns = await GoogleCampaign.findAll({
    where: { organizationId },
    include: [{ model: GoogleAdInsight, as: 'insights', separate: true, order: [['syncedAt', 'DESC']], limit: 1 }],
  });

  const totals = { spend: 0, revenue: 0, conversions: 0, impressions: 0, clicks: 0 };
  let campaignsWithData = 0;

  for (const campaign of campaigns) {
    const insight = campaign.insights?.[0];
    if (!insight) continue;
    campaignsWithData++;
    totals.spend += Number(insight.spend || 0);
    totals.revenue += Number(insight.conversionsValue || 0);
    totals.conversions += Number(insight.conversions || 0);
    totals.impressions += Number(insight.impressions || 0);
    totals.clicks += Number(insight.clicks || 0);
  }

  const safeDivide = (numerator, denominator) => (denominator > 0 ? numerator / denominator : null);

  return {
    campaignCount: campaigns.length,
    campaignsWithData,
    spend: totals.spend,
    revenue: totals.revenue,
    conversions: totals.conversions,
    impressions: totals.impressions,
    clicks: totals.clicks,
    reach: null, // not a meaningful concept for Search campaigns
    roas: safeDivide(totals.revenue, totals.spend),
    cpa: safeDivide(totals.spend, totals.conversions),
    ctr: safeDivide(totals.clicks, totals.impressions) != null ? safeDivide(totals.clicks, totals.impressions) * 100 : null,
    cpc: safeDivide(totals.spend, totals.clicks),
    cpm: safeDivide(totals.spend, totals.impressions) != null ? safeDivide(totals.spend, totals.impressions) * 1000 : null,
    frequency: null,
  };
};

// Daily spend over the last `days` days, summed across the business's Google campaigns, in the same shape as the Meta spend trend ([{ date, spend }]) so the two Manage pages
// draw the same chart. The daily history is used when it exists (it has one row per campaign per day); before that, the once-a-day snapshots are used.
const getGoogleSpendTrend = async (organizationId, userId, days = 30) => {
  await assertMembership(organizationId, userId);
  const span = Math.min(90, Math.max(1, Number(days) || 30));
  const since = new Date(Date.now() - span * 24 * 60 * 60 * 1000);
  const campaigns = await GoogleCampaign.findAll({ where: { organizationId }, attributes: ['id'] });
  const ids = campaigns.map((c) => c.id);
  if (!ids.length) return [];
  const byDay = {};
  const daily = await GoogleCampaignDailyInsight.findAll({ where: { campaignId: { [Op.in]: ids }, date: { [Op.gte]: since.toISOString().slice(0, 10) } }, order: [['date', 'ASC']] });
  if (daily.length) {
    for (const r of daily) byDay[r.date] = (byDay[r.date] || 0) + Number(r.spend || 0);
  } else {
    const rows = await GoogleAdInsight.findAll({ where: { campaignId: { [Op.in]: ids }, syncedAt: { [Op.gte]: since } }, order: [['syncedAt', 'ASC']] });
    for (const r of rows) { const day = r.syncedAt.toISOString().slice(0, 10); byDay[day] = (byDay[day] || 0) + Number(r.spend || 0); }
  }
  return Object.entries(byDay).sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, spend]) => ({ date, spend }));
};

// Mirrors getCampaignMonitoringInternal in metaAds.service.js exactly -
// same comparison logic, same MONITORED_METRICS shape (minus frequency,
// which genuinely doesn't apply to Search campaigns), so Anomaly
// Detection can call either one interchangeably.
const getGoogleCampaignMonitoringInternal = async (campaign, days = 30) => {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const rows = await GoogleAdInsight.findAll({
    where: { campaignId: campaign.id, syncedAt: { [Op.gte]: since } },
    order: [['syncedAt', 'ASC']],
  });

  const withDerived = (row) => ({
    date: row.syncedAt.toISOString().slice(0, 10),
    at: row.syncedAt.toISOString(),
    clicks: Number(row.clicks || 0),
    impressions: Number(row.impressions || 0),
    spend: Number(row.spend || 0),
    ctr: row.ctr != null ? Number(row.ctr) : null,
    cpm: row.impressions > 0 ? (Number(row.spend) / Number(row.impressions)) * 1000 : null,
    frequency: null, // not a meaningful concept for Search campaigns
    conversions: Number(row.conversions || 0),
    revenue: Number(row.conversionsValue || 0),
    cpa: row.conversions > 0 ? Number(row.spend) / Number(row.conversions) : null,
    roas: row.spend > 0 && row.conversionsValue != null ? Number(row.conversionsValue) / Number(row.spend) : null,
    conversionRate: row.clicks > 0 ? (Number(row.conversions) / Number(row.clicks)) * 100 : null,
  });

  const series = rows.map(withDerived);
  const midpoint = Math.floor(rows.length / 2);
  const previousHalf = series.slice(0, midpoint);
  const currentHalf = series.slice(midpoint);

  const avgMetric = (list, key) => {
    const values = list.map((r) => r[key]).filter((v) => v != null);
    return values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : null;
  };

  const MONITORED_METRICS = ['spend', 'cpa', 'roas', 'ctr', 'cpm', 'frequency', 'conversionRate'];
  const comparison = {};
  for (const metric of MONITORED_METRICS) {
    const previous = avgMetric(previousHalf, metric);
    const current = avgMetric(currentHalf, metric);
    const percentChange = previous != null && previous !== 0 && current != null ? ((current - previous) / previous) * 100 : null;
    comparison[metric] = { previous, current, percentChange };
  }

  return {
    campaign: { id: campaign.id, name: campaign.name, status: campaign.status, currency: campaign.adAccount?.currencyCode },
    series,
    comparison,
    daysCovered: days,
  };
};

module.exports = {
  listCampaignAdGroups,
  buildAuthUrl,
  handleCallback,
  listAdAccounts,
  disconnectAdAccount,
  syncNow,
  syncAllAdAccounts,
  listCampaigns,
  getGoogleDashboardSummary,
  getGoogleSpendTrend,
  getGoogleCampaignMonitoringInternal,
  microsToUnits,
};
