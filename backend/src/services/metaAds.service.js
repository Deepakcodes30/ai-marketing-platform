const { logHttpError } = require('../utils/httpErrorLog.util');
const axios = require('axios');
const { Op } = require('sequelize');
const {
  MetaAdAccount,
  MetaCampaign,
  MetaAdSet,
  MetaAdCreative,
  MetaAd,
  MetaAudience,
  MetaCampaignInsight,
  MetaAdInsight,
} = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const entitlements = require('./entitlements.service');
const { isMetaRevokedTokenError } = require('../utils/metaErrors.util');
const { encrypt, decrypt } = require('../utils/tokenEncryption.util');
const { signState, verifyState } = require('../utils/oauthState.util');
const env = require('../config/env');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
// Marketing API calls use their own, separately-configured version - see
// the comment in config/env.js on why this is distinct from the Graph API
// version used by Steps 26-29.
const { syncDailyInsights } = require('./metaDailySync.service');
const MARKETING_BASE = `https://graph.facebook.com/${env.meta.marketingApiVersion}`;
const OAUTH_BASE = `https://www.facebook.com/${env.meta.marketingApiVersion}/dialog/oauth`;
const TOKEN_BASE = `https://graph.facebook.com/${env.meta.marketingApiVersion}/oauth/access_token`;

// ads_management is required for real campaign/ad set/ad creation
// (approveDraft) - added once that was built. This is a Meta restricted
// permission: it requires either App Review approval or, during
// development, adding the connecting user as a test/developer user with
// the permission explicitly granted in the Meta App dashboard. Existing
// connections made before this change only have ads_read - they need to
// disconnect and reconnect to pick up the new scope.
const buildAuthUrl = async (organizationId, userId) => {
  // Without this a stranger could start a connection that attaches THEIR ad account to someone else's workspace.
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const state = await signState({ organizationId, userId });
  const params = new URLSearchParams({
    client_id: env.meta.appId,
    redirect_uri: env.meta.adsRedirectUri,
    state,
    response_type: 'code',
    auth_type: 'rerequest',
    scope: 'ads_read,ads_management,business_management',
  });
  return `${OAUTH_BASE}?${params.toString()}`;
};

const handleCallback = async (code, state) => {
  const { organizationId, userId } = await verifyState(state);
  // The person may have been removed (or demoted) since they started; the link must not outlive their access.
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const tokenResponse = await axios.get(TOKEN_BASE, {
    params: {
      client_id: env.meta.appId,
      client_secret: env.meta.appSecret,
      redirect_uri: env.meta.adsRedirectUri,
      code,
    },
  });
  const userAccessToken = tokenResponse.data.access_token;

  // A user-level token can see every ad account they have a role on -
  // discover all of them in one call rather than requiring the person to
  // pick one blind.
  const accountsResponse = await axios.get(`${MARKETING_BASE}/me/adaccounts`, {
    params: {
      fields: 'id,name,currency,timezone_name,account_status',
      access_token: userAccessToken,
    },
  });

  const encryptedToken = encrypt(userAccessToken);
  // as many of the accounts as the plan has room for; a refresh of one that is already connected takes no new place
  const found = accountsResponse.data.data || [];
  const { connected, skipped, limit } = await entitlements.connectWithinLimit(organizationId, found, {
    consumes: async (acc) => (await MetaAdAccount.findOne({ where: { organizationId, metaAdAccountId: acc.id }, attributes: ['status'] }))?.status !== 'connected',
    connect: async (acc) => {
      const [account] = await MetaAdAccount.findOrCreate({
        where: { organizationId, metaAdAccountId: acc.id },
        defaults: {
          organizationId,
          metaAdAccountId: acc.id,
          name: acc.name,
          currency: acc.currency,
          timezoneName: acc.timezone_name,
          accountStatus: String(acc.account_status),
          accessToken: encryptedToken,
          connectedByUserId: userId,
          status: 'connected',
        },
      });
      // Re-connecting refreshes the token and reactivates a previously
      // revoked account, rather than silently ignoring the new auth.
      await account.update({
        accessToken: encryptedToken,
        status: 'connected',
        name: acc.name,
        currency: acc.currency,
        timezoneName: acc.timezone_name,
        accountStatus: String(acc.account_status),
      });
      return account;
    },
  });
  connected.limitNotice = entitlements.adAccountNotice(skipped, limit);

  if (connected.length === 0) {
    throw new AppError(
      'Connected to Meta, but no ad accounts were found for this login. Make sure you have a role on a Meta ad account and try again.',
      400,
      'VALIDATION_ERROR'
    );
  }

  return connected;
};

const listAdAccounts = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return MetaAdAccount.findAll({ where: { organizationId }, order: [['createdAt', 'DESC']] });
};

const disconnectAdAccount = async (organizationId, userId, adAccountId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const account = await MetaAdAccount.findOne({ where: { id: adAccountId, organizationId } });
  if (!account) throw new AppError('Ad account not found.', 404, 'NOT_FOUND');
  await account.update({ status: 'revoked' });
  return account;
};

// The real pixels Meta reports for this specific ad account - never
// assumed to be a single pixel, and never silently narrowed to "the
// first one" by this app. A serious advertiser can have several (an old
// website's pixel still installed, the current website's real pixel,
// even another brand's pixel sharing the same ad account), and nothing
// about "a pixel exists" tells you which one is the right one for THIS
// account's campaigns.
const listAvailablePixels = async (organizationId, userId, adAccountId) => {
  await assertMembership(organizationId, userId);
  const account = await MetaAdAccount.unscoped().findOne({ where: { id: adAccountId, organizationId, status: 'connected' } });
  if (!account) throw new AppError('Ad account not found or not connected.', 404, 'NOT_FOUND');
  const accessToken = decrypt(account.accessToken);
  const response = await axios.get(`${MARKETING_BASE}/${account.metaAdAccountId}/adspixels`, {
    params: { fields: 'id,name,last_fired_time', access_token: accessToken },
  });
  return (response.data.data || []).map((p) => ({ ...p, isPrimary: p.id === account.primaryPixelId }));
};

// The one, explicit choice this app stores and reuses for every future
// campaign and retargeting audience built from this ad account - "the
// connected advertising configuration" the Pixel selection lives on,
// not something re-picked per campaign draft the way the Page is.
// Validated against this account's own real pixel list first, so a
// pixel genuinely unrelated to this ad account (wrong id, a typo, a
// pixel belonging to a different ad account entirely) can never be set.
const setPrimaryPixel = async (organizationId, userId, adAccountId, pixelId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const account = await MetaAdAccount.unscoped().findOne({ where: { id: adAccountId, organizationId, status: 'connected' } });
  if (!account) throw new AppError('Ad account not found or not connected.', 404, 'NOT_FOUND');
  const accessToken = decrypt(account.accessToken);
  const response = await axios.get(`${MARKETING_BASE}/${account.metaAdAccountId}/adspixels`, {
    params: { fields: 'id', access_token: accessToken },
  });
  const realPixelIds = new Set((response.data.data || []).map((p) => p.id));
  if (!realPixelIds.has(String(pixelId))) {
    throw new AppError('This Pixel does not belong to this ad account. Choose one from the list of pixels Meta reports for it.', 400, 'VALIDATION_ERROR');
  }
  await account.update({ primaryPixelId: String(pixelId) });
  return account;
};

// Real, Meta-reported event activity for a pixel - closes the other half
// of the "pick blindly" problem: even the RIGHT pixel can have never
// actually recorded the specific event a campaign is about to optimize
// toward (a common real gap: a business's checkout page never got the
// Purchase event's tracking code added). Uses Meta's own documented
// event_last_fired_time edge, which takes a specific event name and
// reports whether/when it has fired - a direct, targeted answer to
// exactly this question, rather than parsing a broader stats
// aggregation this app has no confirmed response shape for.
// The campaign settings name a conversion by Meta's optimization enum (LEAD, COMPLETE_REGISTRATION ...), but a Pixel records events under their standard names
// (Lead, CompleteRegistration ...). Asking the Pixel about the enum spelling is an invalid parameter (error 100), so the name is translated first.
const PIXEL_EVENT_NAMES = {
  LEAD: 'Lead', CONTACT: 'Contact', SCHEDULE: 'Schedule', SUBMIT_APPLICATION: 'SubmitApplication', COMPLETE_REGISTRATION: 'CompleteRegistration', PURCHASE: 'Purchase',
  ADD_TO_CART: 'AddToCart', INITIATED_CHECKOUT: 'InitiateCheckout', CONTENT_VIEW: 'ViewContent', SEARCH: 'Search', SUBSCRIBE: 'Subscribe', START_TRIAL: 'StartTrial',
  DONATE: 'Donate', FIND_LOCATION: 'FindLocation', CUSTOMIZE_PRODUCT: 'CustomizeProduct', ADD_PAYMENT_INFO: 'AddPaymentInfo', ADD_TO_WISHLIST: 'AddToWishlist',
};
const pixelEventName = (eventName) => PIXEL_EVENT_NAMES[eventName] || eventName;

// Two ways to ask, because Meta answers the first one with error 100 for some Pixels: the event's last-fired time, then (only if that call errors) the Pixel's own
// event counts for the last 7 days, which is as far back as Meta's stats go. If both calls error, the first error is kept so the person is told what Meta said.
const hasEventFiredOnPixel = async (metaPixelId, accessToken, eventName) => {
  const event = pixelEventName(eventName);
  try {
    const response = await axios.get(`${MARKETING_BASE}/${metaPixelId}/event_last_fired_time`, { params: { event, access_token: accessToken } });
    return (response.data.data || []).length > 0;
  } catch (firstErr) {
    try {
      const now = Math.floor(Date.now() / 1000);
      let url = `${MARKETING_BASE}/${metaPixelId}/stats`;
      let params = { aggregation: 'event', start_time: now - 7 * 86400 + 60, end_time: now, access_token: accessToken };
      for (let page = 0; page < 5 && url; page += 1) {
        const res = await axios.get(url, { params, timeout: 20000 });
        const seen = (res.data.data || []).some((bucket) => ((bucket && bucket.data) || []).some((row) => row && row.value === event && Number(row.count) > 0));
        if (seen) return true;
        const next = res.data.paging && res.data.paging.next;
        url = typeof next === 'string' && next.startsWith('https://graph.facebook.com/') ? next : null; // only ever follow Meta's own links
        params = undefined;
      }
      return false;
    } catch (secondErr) {
      secondErr.firstAttempt = firstErr;
      throw secondErr;
    }
  }
};

// Meta's conversion tracking uses a flexible, open-ended action_type
// taxonomy that varies by how the advertiser has configured pixel/
// conversion events (common purchase-related types include "purchase",
// "omni_purchase", and "offsite_conversion.fb_pixel_purchase" depending
// on setup) - sum across all of them found, rather than assuming one
// exact name, since a real campaign might report under any of these.
const PURCHASE_ACTION_TYPES = ['purchase', 'omni_purchase', 'offsite_conversion.fb_pixel_purchase'];

const extractConversionCount = (actions) => {
  if (!actions) return null;
  const matches = actions.filter((a) => PURCHASE_ACTION_TYPES.includes(a.action_type));
  if (matches.length === 0) return null;
  return matches.reduce((sum, a) => sum + Number(a.value || 0), 0);
};

const extractRevenue = (actionValues) => {
  if (!actionValues) return null;
  const matches = actionValues.filter((a) => PURCHASE_ACTION_TYPES.includes(a.action_type));
  if (matches.length === 0) return null;
  return matches.reduce((sum, a) => sum + Number(a.value || 0), 0);
};

const hasInsightSnapshotToday = async (campaignId) => {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const existing = await MetaCampaignInsight.findOne({
    where: { campaignId, syncedAt: { [Op.gte]: startOfToday } },
  });
  return !!existing;
};

// Ad-level insights are the genuinely new capability Step 35 (Creative
// Intelligence) needs - campaign-level aggregates can't distinguish
// between different creatives running in the same campaign. Same daily
// throttle pattern as campaign insights, for the same reason.
const hasAdInsightSnapshotToday = async (adId) => {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const existing = await MetaAdInsight.findOne({
    where: { adId, syncedAt: { [Op.gte]: startOfToday } },
  });
  return !!existing;
};

// Pulls campaigns, ad sets, ads, creatives, audiences, and a 30-day
// insights snapshot for one connected ad account - real, separate Graph
// API calls per the Marketing API's node/edge structure (an ad account
// doesn't return its full tree in one call).
const syncAdAccount = async (account) => {
  const accessToken = decrypt(account.accessToken);
  let campaignCount = 0;

  const campaignsResponse = await axios.get(`${MARKETING_BASE}/${account.metaAdAccountId}/campaigns`, {
    params: {
      fields: 'id,name,objective,status,daily_budget,lifetime_budget,start_time,stop_time',
      access_token: accessToken,
    },
  });

  for (const c of campaignsResponse.data.data || []) {
    const [campaign] = await MetaCampaign.findOrCreate({
      where: { adAccountId: account.id, metaCampaignId: c.id },
      defaults: { organizationId: account.organizationId, adAccountId: account.id, metaCampaignId: c.id },
    });
    await campaign.update({
      name: c.name,
      objective: c.objective,
      status: c.status,
      // Meta returns budgets in the account's smallest currency unit
      // (e.g. paise for INR, cents for USD) - convert to a real decimal
      // amount for storage/display.
      dailyBudget: c.daily_budget ? Number(c.daily_budget) / 100 : null,
      lifetimeBudget: c.lifetime_budget ? Number(c.lifetime_budget) / 100 : null,
      startTime: c.start_time || null,
      stopTime: c.stop_time || null,
      lastSyncedAt: new Date(),
    });
    campaignCount++;

    // Ad sets for this specific campaign
    const adSetsResponse = await axios.get(`${MARKETING_BASE}/${c.id}/adsets`, {
      params: {
        fields: 'id,name,status,daily_budget,optimization_goal,billing_event,targeting',
        access_token: accessToken,
      },
    });
    for (const as of adSetsResponse.data.data || []) {
      const [adSet] = await MetaAdSet.findOrCreate({
        where: { campaignId: campaign.id, metaAdSetId: as.id },
        defaults: { organizationId: account.organizationId, campaignId: campaign.id, metaAdSetId: as.id },
      });
      await adSet.update({
        name: as.name,
        status: as.status,
        dailyBudget: as.daily_budget ? Number(as.daily_budget) / 100 : null,
        optimizationGoal: as.optimization_goal,
        billingEvent: as.billing_event,
        targeting: as.targeting || null,
        lastSyncedAt: new Date(),
      });

      // Ads for this specific ad set
      const adsResponse = await axios.get(`${MARKETING_BASE}/${as.id}/ads`, {
        params: { fields: 'id,name,status,creative', access_token: accessToken },
      });
      for (const ad of adsResponse.data.data || []) {
        let creativeRecord = null;
        if (ad.creative?.id) {
          [creativeRecord] = await MetaAdCreative.findOrCreate({
            where: { adAccountId: account.id, metaCreativeId: ad.creative.id },
            defaults: {
              organizationId: account.organizationId,
              adAccountId: account.id,
              metaCreativeId: ad.creative.id,
            },
          });
        }
        const [adRecord] = await MetaAd.findOrCreate({
          where: { adSetId: adSet.id, metaAdId: ad.id },
          defaults: { organizationId: account.organizationId, adSetId: adSet.id, metaAdId: ad.id },
        });
        await adRecord.update({
          name: ad.name,
          status: ad.status,
          creativeId: creativeRecord?.id || null,
          lastSyncedAt: new Date(),
        });

        try {
          if (!(await hasAdInsightSnapshotToday(adRecord.id))) {
            const adInsightsResponse = await axios.get(`${MARKETING_BASE}/${ad.id}/insights`, {
              params: {
                fields: 'spend,impressions,clicks,ctr,cpc,cpm,reach,frequency,actions,action_values',
                date_preset: 'last_30d',
                access_token: accessToken,
              },
            });
            const row = adInsightsResponse.data.data?.[0];
            if (row) {
              await MetaAdInsight.create({
                adId: adRecord.id,
                spend: row.spend || 0,
                impressions: row.impressions || 0,
                clicks: row.clicks || 0,
                ctr: row.ctr || 0,
                cpc: row.cpc || 0,
                cpm: row.cpm || 0,
                reach: row.reach || 0,
                frequency: row.frequency || 0,
                conversions: extractConversionCount(row.actions),
                revenue: extractRevenue(row.action_values),
                dateStart: row.date_start || null,
                dateStop: row.date_stop || null,
                syncedAt: new Date(),
              });
            }
          }
        } catch (err) {
          // Same reasoning as campaign insights - a brand-new ad with no
          // delivery yet can fail here independently of the structural
          // sync succeeding, so log and continue rather than aborting.
          logHttpError(`[metaAds] ad-level insights fetch failed for ad ${ad.id}:`, err);
        }
      }
    }

    // Campaign-level insights - the "Performance data" Step 30 explicitly
    // calls out. Fetched separately since /insights is its own edge, not
    // a field on the campaign object itself. Throttled to once per day
    // per campaign (see hasInsightSnapshotToday) - last_30d is a slow-
    // moving rolling window, so a fresh row every 30-minute sync tick
    // would just bloat the table without adding meaningful history.
    try {
      if (!(await hasInsightSnapshotToday(campaign.id))) {
        const insightsResponse = await axios.get(`${MARKETING_BASE}/${c.id}/insights`, {
          params: {
            fields: 'spend,impressions,clicks,ctr,cpc,cpm,reach,frequency,actions,action_values',
            date_preset: 'last_30d',
            access_token: accessToken,
          },
        });
        const row = insightsResponse.data.data?.[0];
        if (row) {
          await MetaCampaignInsight.create({
            campaignId: campaign.id,
            spend: row.spend || 0,
            impressions: row.impressions || 0,
            clicks: row.clicks || 0,
            ctr: row.ctr || 0,
            cpc: row.cpc || 0,
            cpm: row.cpm || 0,
            reach: row.reach || 0,
            frequency: row.frequency || 0,
            actions: row.actions || null,
            conversions: extractConversionCount(row.actions),
            revenue: extractRevenue(row.action_values),
            dateStart: row.date_start || null,
            dateStop: row.date_stop || null,
            syncedAt: new Date(),
          });
        }
      }
    } catch (err) {
      // Insights can fail independently of the structural sync (e.g. a
      // brand-new campaign with no delivery yet) - log and continue
      // rather than aborting the whole account sync over it.
      logHttpError(`[metaAds] insights fetch failed for campaign ${c.id}:`, err);
    }
  }

  // Account-level audiences (not tied to a specific campaign)
  const audiencesResponse = await axios.get(`${MARKETING_BASE}/${account.metaAdAccountId}/customaudiences`, {
    params: { fields: 'id,name,subtype,approximate_count', access_token: accessToken },
  });
  for (const a of audiencesResponse.data.data || []) {
    const [audience] = await MetaAudience.findOrCreate({
      where: { adAccountId: account.id, metaAudienceId: a.id },
      defaults: { organizationId: account.organizationId, adAccountId: account.id, metaAudienceId: a.id },
    });
    await audience.update({ name: a.name, subtype: a.subtype, approximateCount: a.approximate_count || null });
  }

  // day-by-day results, for measuring campaigns and actions fairly (non-fatal, own throttle)
  await syncDailyInsights(account, accessToken);

  await account.update({ lastSyncedAt: new Date() });
  return campaignCount;
};

const syncNow = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const accounts = await MetaAdAccount.unscoped().findAll({ where: { organizationId, status: 'connected' } });
  let totalCampaigns = 0;
  for (const account of accounts) {
    try {
      totalCampaigns += await syncAdAccount(account);
    } catch (err) {
      logHttpError(`[metaAds] sync failed for ad account ${account.id}:`, err);
      if (isMetaRevokedTokenError(err)) await account.update({ status: 'revoked' });
    }
  }
  return { accountsSynced: accounts.length, campaignsFound: totalCampaigns };
};

// Called by the background poller.
const syncAllAdAccounts = async () => {
  const accounts = await MetaAdAccount.unscoped().findAll({ where: { status: 'connected', ...await require('./accountStatus.service').activeOnly() } });
  let synced = 0;
  for (const account of accounts) {
    try {
      await syncAdAccount(account);
      synced++;
    } catch (err) {
      logHttpError(`[metaAds] scheduled sync failed for ad account ${account.id}:`, err);
      if (isMetaRevokedTokenError(err)) await account.update({ status: 'revoked' });
    }
  }
  return synced;
};

// Aggregates the LATEST insight snapshot per campaign into org-wide KPIs.
// Ratios (CTR/CPC/CPM/frequency) are recomputed from the underlying totals
// rather than averaging each campaign's own ratio - averaging ratios
// directly would be mathematically wrong when campaigns differ hugely in
// scale (a tiny test campaign's 50% CTR shouldn't count as much as a
// campaign with 10x the impressions).
const getDashboardSummary = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);

  const campaigns = await MetaCampaign.findAll({
    where: { organizationId },
    include: [{ model: MetaCampaignInsight, as: 'insights', separate: true, order: [['syncedAt', 'DESC']], limit: 1 }],
  });

  const totals = { spend: 0, revenue: 0, conversions: 0, impressions: 0, clicks: 0, reach: 0 };
  let campaignsWithData = 0;

  for (const campaign of campaigns) {
    const insight = campaign.insights?.[0];
    if (!insight) continue;
    campaignsWithData++;
    totals.spend += Number(insight.spend || 0);
    totals.revenue += Number(insight.revenue || 0);
    totals.conversions += Number(insight.conversions || 0);
    totals.impressions += Number(insight.impressions || 0);
    totals.clicks += Number(insight.clicks || 0);
    totals.reach += Number(insight.reach || 0);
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
    reach: totals.reach,
    roas: safeDivide(totals.revenue, totals.spend),
    cpa: safeDivide(totals.spend, totals.conversions),
    ctr: safeDivide(totals.clicks, totals.impressions) != null ? safeDivide(totals.clicks, totals.impressions) * 100 : null,
    cpc: safeDivide(totals.spend, totals.clicks),
    cpm: safeDivide(totals.spend, totals.impressions) != null ? safeDivide(totals.spend, totals.impressions) * 1000 : null,
    frequency: safeDivide(totals.impressions, totals.reach),
  };
};

// A spend-over-time series for the dashboard chart, using the daily
// insight history that accumulates now that syncing is throttled to once
// per campaign per day (see hasInsightSnapshotToday above).
const getSpendTrend = async (organizationId, userId, days = 30) => {
  await assertMembership(organizationId, userId);
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  const campaigns = await MetaCampaign.findAll({ where: { organizationId }, attributes: ['id'] });
  const campaignIds = campaigns.map((c) => c.id);
  if (campaignIds.length === 0) return [];

  const rows = await MetaCampaignInsight.findAll({
    where: { campaignId: { [Op.in]: campaignIds }, syncedAt: { [Op.gte]: since } },
    order: [['syncedAt', 'ASC']],
  });

  // Group by calendar day, summing spend across all campaigns that day.
  const byDay = {};
  for (const row of rows) {
    const day = row.syncedAt.toISOString().slice(0, 10);
    byDay[day] = (byDay[day] || 0) + Number(row.spend || 0);
  }
  return Object.entries(byDay).map(([date, spend]) => ({ date, spend }));
};

const listCampaigns = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return MetaCampaign.findAll({
    where: { organizationId },
    include: [
      { model: MetaAdAccount, as: 'adAccount', attributes: ['id', 'name', 'currency'] },
      { model: MetaCampaignInsight, as: 'insights', separate: true, order: [['syncedAt', 'DESC']], limit: 1 },
    ],
    order: [['createdAt', 'DESC']],
  });
};

// Real, continuous monitoring for one campaign - the daily insight history
// already accumulates from the throttled sync (Step 31), this just
// exposes it as a proper time series instead of only the latest snapshot,
// and adds the one derived metric never computed before (conversion
// rate). Period-over-period comparison is included specifically because
// it's what Step 39 (Anomaly Detection) will need to build on - "CPA
// increased 34% over the last 72 hours" requires exactly this kind of
// before/after framing to already exist.
// The actual monitoring logic, with no membership check - usable both by
// the public, user-facing function below AND by system-level callers
// (the anomaly detection scheduler) that have no user context to check
// membership against, matching how syncAllAdAccounts has no userId either.
const getCampaignMonitoringInternal = async (campaign, days = 30) => {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const rows = await MetaCampaignInsight.findAll({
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
    cpm: row.cpm != null ? Number(row.cpm) : null,
    frequency: row.frequency != null ? Number(row.frequency) : null,
    conversions: Number(row.conversions || 0),
    revenue: Number(row.revenue || 0),
    cpa: row.conversions > 0 ? Number(row.spend) / Number(row.conversions) : null,
    roas: row.spend > 0 && row.revenue != null ? Number(row.revenue) / Number(row.spend) : null,
    // The one metric never computed anywhere before this step.
    conversionRate: row.clicks > 0 ? (Number(row.conversions) / Number(row.clicks)) * 100 : null,
  });

  const series = rows.map(withDerived);

  // Split the window in half for a genuine before/after comparison,
  // rather than just "first day vs last day" which would be noisy.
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
    campaign: { id: campaign.id, name: campaign.name, status: campaign.status, currency: campaign.adAccount?.currency },
    series,
    comparison,
    daysCovered: days,
  };
};

// Public, user-facing version - checks membership, looks up the real
// campaign, then delegates to the internal core above.
const getCampaignMonitoring = async (organizationId, userId, campaignId, days = 30) => {
  await assertMembership(organizationId, userId);
  const campaign = await MetaCampaign.findOne({ where: { id: campaignId, organizationId }, include: [{ model: MetaAdAccount, as: 'adAccount' }] });
  if (!campaign) throw new AppError('Campaign not found.', 404, 'NOT_FOUND');
  return getCampaignMonitoringInternal(campaign, days);
};

const getCampaignDetail = async (organizationId, userId, campaignId) => {
  await assertMembership(organizationId, userId);
  const campaign = await MetaCampaign.findOne({
    where: { id: campaignId, organizationId },
    include: [
      { model: MetaAdAccount, as: 'adAccount' },
      {
        model: MetaAdSet,
        as: 'adSets',
        include: [{ model: MetaAd, as: 'ads', include: [{ model: MetaAdCreative, as: 'creative' }] }],
      },
      { model: MetaCampaignInsight, as: 'insights', separate: true, order: [['syncedAt', 'DESC']], limit: 1 },
    ],
  });
  if (!campaign) throw new AppError('Campaign not found.', 404, 'NOT_FOUND');
  return campaign;
};

const listAudiences = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return MetaAudience.findAll({
    where: { organizationId },
    include: [{ model: MetaAdAccount, as: 'adAccount', attributes: ['id', 'name'] }],
    order: [['createdAt', 'DESC']],
  });
};

module.exports = {
  buildAuthUrl,
  handleCallback,
  listAdAccounts,
  disconnectAdAccount,
  listAvailablePixels,
  setPrimaryPixel,
  hasEventFiredOnPixel,
  pixelEventName,
  syncNow,
  syncAllAdAccounts,
  listCampaigns,
  getCampaignDetail,
  getCampaignMonitoring,
  getCampaignMonitoringInternal,
  listAudiences,
  getDashboardSummary,
  getSpendTrend,
};
