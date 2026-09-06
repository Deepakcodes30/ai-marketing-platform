const axios = require('axios');
const { Op } = require('sequelize');
const {
  GoogleAdAccount,
  GoogleCampaign,
  GoogleAdGroup,
  GoogleAd,
  GoogleAdInsight,
} = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { encrypt, decrypt } = require('../utils/tokenEncryption.util');
const { signState, verifyState } = require('../utils/oauthState.util'); // shared with Meta - genuinely provider-agnostic
const env = require('../config/env');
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

const buildAuthUrl = (organizationId, userId) => {
  const state = signState({ organizationId, userId });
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

const authHeaders = (accessToken) => ({
  Authorization: `Bearer ${accessToken}`,
  'developer-token': env.google.adsDeveloperToken,
  'Content-Type': 'application/json',
});

const handleCallback = async (code, state) => {
  const { organizationId, userId } = verifyState(state);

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
  const connected = [];
  for (const resourceName of resourceNames) {
    const customerId = resourceName.split('/')[1]; // "customers/1234567890" -> "1234567890"

    let accountInfo = { descriptiveName: null, currencyCode: null, timeZone: null };
    try {
      const infoResponse = await axios.post(
        `${ADS_API_BASE}/customers/${customerId}/googleAds:search`,
        { query: 'SELECT customer.descriptive_name, customer.currency_code, customer.time_zone FROM customer LIMIT 1' },
        { headers: authHeaders(tokens.access_token) }
      );
      const row = infoResponse.data.results?.[0]?.customer;
      if (row) accountInfo = { descriptiveName: row.descriptiveName, currencyCode: row.currencyCode, timeZone: row.timeZone };
    } catch (err) {
      // A manager (MCC) account or one with restricted access can fail
      // this lookup independently of the account being genuinely
      // connectable - log and continue with null metadata rather than
      // aborting the whole connection.
      console.error(`[googleAds] could not fetch account info for ${customerId}:`, err.response?.data || err.message);
    }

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
      },
    });
    await account.update({
      refreshToken: encryptedRefreshToken,
      status: 'connected',
      name: accountInfo.descriptiveName,
      currencyCode: accountInfo.currencyCode,
      timeZone: accountInfo.timeZone,
    });
    connected.push(account);
  }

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
  const headers = authHeaders(accessToken);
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
      console.error(`[googleAds] insights fetch failed for campaign ${c.id}:`, err.response?.data || err.message);
    }
  }

  await account.update({ lastSyncedAt: new Date() });
  return campaignCount;
};

const syncNow = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const accounts = await GoogleAdAccount.findAll({ where: { organizationId, status: 'connected' } });
  let totalCampaigns = 0;
  for (const account of accounts) {
    try {
      totalCampaigns += await syncAdAccount(account);
    } catch (err) {
      console.error(`[googleAds] sync failed for ad account ${account.id}:`, err.response?.data || err.message);
    }
  }
  return { accountsSynced: accounts.length, campaignsFound: totalCampaigns };
};

const syncAllAdAccounts = async () => {
  const accounts = await GoogleAdAccount.findAll({ where: { status: 'connected' } });
  let synced = 0;
  for (const account of accounts) {
    try {
      await syncAdAccount(account);
      synced++;
    } catch (err) {
      console.error(`[googleAds] scheduled sync failed for ad account ${account.id}:`, err.response?.data || err.message);
    }
  }
  return synced;
};

const listCampaigns = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return GoogleCampaign.findAll({
    where: { organizationId },
    include: [
      { model: GoogleAdAccount, as: 'adAccount', attributes: ['id', 'name', 'currencyCode'] },
      { model: GoogleAdInsight, as: 'insights', separate: true, order: [['syncedAt', 'DESC']], limit: 1 },
    ],
    order: [['createdAt', 'DESC']],
  });
};

module.exports = {
  buildAuthUrl,
  handleCallback,
  listAdAccounts,
  disconnectAdAccount,
  syncNow,
  syncAllAdAccounts,
  listCampaigns,
  microsToUnits,
};
