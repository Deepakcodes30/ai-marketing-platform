// Granular Google reporting: what each AD, each ASSET (headline / description), each SEARCH TERM and each LANDING PAGE actually did.
//
// Until now only campaign-level numbers were kept, on the stated ground that Google "doesn't expose per-ad reporting". It does: ad_group_ad carries per-ad
// metrics, ad_group_ad_asset_view carries per-asset metrics and Google's own performance label for every headline and description of a responsive search ad,
// and search_term_view carries the real searches. Every ad in a campaign therefore used to "inherit" the campaign's numbers.
//
// Things this is careful about, all from Google's documentation:
//   - search_term_view aggregates by search term at the AD GROUP level and has no Performance Max data.
//   - Adding a SEGMENT (the triggering keyword, the match source) to a query keeps only the rows that have that segment and drops the rest. So the core search-term
//     query selects NO segments (every row), and the keyword / match-source detail comes from SEPARATE queries that are merged in.
//   - Google does not disclose the search terms behind a large share of impressions and clicks (privacy). Search-term data is therefore always PARTIAL, which the
//     analysis measures and shows rather than hiding.
//   - Asset metrics are per ad-asset pairing and are NOT additive: one impression shows several assets at once.
//
// Each rolling window (30 days) is REPLACED on every sync, and a failure in one pull never stops the others.

const crypto = require('crypto');
const { Op } = require('sequelize');
const {
  GoogleCampaign,
  GoogleAdGroup,
  GoogleAd,
  GoogleAdPerformance,
  GoogleAssetPerformance,
  GoogleSearchTerm,
  GoogleLandingPagePerformance,
} = require('../models');

const WINDOW_DAYS = 30;
const MIN_HOURS_BETWEEN_SYNCS = 20; // once a day is plenty for 30-day windows
const MAX_PAGES = 20;
const MAX_SEARCH_TERM_ROWS = 5000;
const CHUNK = 500;

const sha1 = (s) => crypto.createHash('sha1').update(String(s)).digest('hex');
const normTerm = (t) => String(t ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const num = (v) => Number(v || 0);
const money = (micros) => Math.round(num(micros) / 1e4) / 100; // micros -> currency units, 2 decimals
const round2 = (v) => Math.round(num(v) * 100) / 100;
const dateOnly = (d) => d.toISOString().slice(0, 10);

const windowDates = (now = new Date(), days = WINDOW_DAYS) => ({ from: dateOnly(new Date(now.getTime() - days * 864e5)), to: dateOnly(now) });

const METRICS = 'metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value';
const between = (w) => `segments.date BETWEEN '${w.from}' AND '${w.to}'`;

const QUERIES = {
  ads: (w) => `SELECT ad_group.id, ad_group_ad.ad.id, ${METRICS} FROM ad_group_ad WHERE ${between(w)} AND ad_group_ad.status != 'REMOVED'`,
  assets: (w) =>
    `SELECT ad_group.id, ad_group_ad.ad.id, asset.id, asset.text_asset.text, ad_group_ad_asset_view.field_type, ad_group_ad_asset_view.performance_label, ad_group_ad_asset_view.pinned_field, ad_group_ad_asset_view.enabled, ${METRICS} FROM ad_group_ad_asset_view WHERE ${between(w)} AND ad_group_ad_asset_view.field_type IN ('HEADLINE', 'DESCRIPTION')`,
  // NO segments: every search term row comes back.
  searchTerms: (w) =>
    `SELECT campaign.id, ad_group.id, search_term_view.search_term, search_term_view.status, ${METRICS} FROM search_term_view WHERE ${between(w)} AND metrics.clicks >= 1 ORDER BY metrics.cost_micros DESC LIMIT ${MAX_SEARCH_TERM_ROWS}`,
  // Segmented - rows without the segment are dropped by Google, which is why these only ENRICH rows the core query already returned.
  triggers: (w) =>
    `SELECT ad_group.id, search_term_view.search_term, segments.keyword.info.text, segments.keyword.info.match_type, metrics.clicks, metrics.conversions FROM search_term_view WHERE ${between(w)} AND metrics.clicks >= 1 LIMIT 10000`,
  sources: (w) =>
    `SELECT ad_group.id, search_term_view.search_term, segments.search_term_match_source, metrics.clicks, metrics.conversions FROM search_term_view WHERE ${between(w)} AND metrics.clicks >= 1 LIMIT 10000`,
  landingPages: (w) => `SELECT campaign.id, ad_group.id, landing_page_view.unexpanded_final_url, ${METRICS} FROM landing_page_view WHERE ${between(w)}`,
};

// Follows nextPageToken (a big account's asset rows - every ad x every headline and description - can exceed one page).
const searchAll = async (post, query) => {
  const results = [];
  let pageToken;
  for (let page = 0; page < MAX_PAGES; page++) {
    const body = await post(pageToken ? { query, pageToken } : { query });
    results.push(...(body.results || []));
    pageToken = body.nextPageToken;
    if (!pageToken) break;
  }
  return results;
};

const addMetrics = (target, m) => {
  target.impressions += num(m?.impressions);
  target.clicks += num(m?.clicks);
  target.cost += money(m?.costMicros);
  target.conversions += num(m?.conversions);
  target.conversionsValue += num(m?.conversionsValue);
};
const zero = () => ({ impressions: 0, clicks: 0, cost: 0, conversions: 0, conversionsValue: 0 });
const finish = (t) => ({ ...t, cost: round2(t.cost), conversions: round2(t.conversions), conversionsValue: round2(t.conversionsValue) });

// ------------------------------------------------------------------- parsing (pure)

const parseAdRows = (results) => {
  const byAd = new Map();
  for (const r of results) {
    const adId = r.adGroupAd?.ad?.id;
    const groupId = r.adGroup?.id;
    if (!adId || !groupId) continue;
    const key = `${groupId}:${adId}`;
    const t = byAd.get(key) || { googleAdGroupId: String(groupId), googleAdId: String(adId), ...zero() };
    addMetrics(t, r.metrics);
    byAd.set(key, t);
  }
  return [...byAd.values()].map(finish);
};

const parseAssetRows = (results) => {
  const byKey = new Map();
  for (const r of results) {
    const v = r.adGroupAdAssetView;
    const adId = r.adGroupAd?.ad?.id;
    const assetId = r.asset?.id;
    if (!v?.fieldType || !adId || !assetId) continue;
    const key = `${r.adGroup?.id}:${adId}:${assetId}:${v.fieldType}`;
    const t = byKey.get(key) || {
      googleAdGroupId: String(r.adGroup?.id),
      googleAdId: String(adId),
      assetId: String(assetId),
      fieldType: v.fieldType,
      text: r.asset?.textAsset?.text ? String(r.asset.textAsset.text).slice(0, 300) : null,
      pinnedField: v.pinnedField && v.pinnedField !== 'UNSPECIFIED' ? v.pinnedField : null,
      performanceLabel: v.performanceLabel || null,
      enabled: v.enabled !== false,
      ...zero(),
    };
    addMetrics(t, r.metrics);
    byKey.set(key, t);
  }
  return [...byKey.values()].map(finish);
};

const parseSearchTermRows = (results) => {
  const byKey = new Map();
  for (const r of results) {
    const term = normTerm(r.searchTermView?.searchTerm);
    const groupId = r.adGroup?.id;
    if (!term || !groupId) continue;
    const key = `${groupId}|${term}`;
    const t = byKey.get(key) || { googleCampaignId: String(r.campaign?.id), googleAdGroupId: String(groupId), term, status: r.searchTermView?.status || null, ...zero() };
    addMetrics(t, r.metrics);
    byKey.set(key, t);
  }
  return [...byKey.values()].map(finish);
};

// Which of the advertiser's keywords triggered each term (rows with no keyword - e.g. AI Max keywordless matches - simply aren't here).
const parseTriggerRows = (results) => {
  const by = new Map();
  for (const r of results) {
    const term = normTerm(r.searchTermView?.searchTerm);
    const text = r.segments?.keyword?.info?.text;
    if (!term || !r.adGroup?.id || !text) continue;
    const key = `${r.adGroup.id}|${term}`;
    const list = by.get(key) || new Map();
    const k = `${String(text).toLowerCase()}|${r.segments.keyword.info.matchType || ''}`;
    const e = list.get(k) || { text: String(text).toLowerCase(), matchType: r.segments.keyword.info.matchType || null, clicks: 0, conversions: 0 };
    e.clicks += num(r.metrics?.clicks);
    e.conversions = round2(e.conversions + num(r.metrics?.conversions));
    list.set(k, e);
    by.set(key, list);
  }
  return new Map([...by].map(([k, list]) => [k, [...list.values()].sort((a, b) => b.clicks - a.clicks).slice(0, 5)]));
};

// AI Max: whether a term came from the advertiser's own keyword, an AI Max broad match, or an AI Max keywordless match.
const parseSourceRows = (results) => {
  const by = new Map();
  for (const r of results) {
    const term = normTerm(r.searchTermView?.searchTerm);
    const source = r.segments?.searchTermMatchSource;
    if (!term || !r.adGroup?.id || !source) continue;
    const key = `${r.adGroup.id}|${term}`;
    const o = by.get(key) || {};
    const e = o[source] || { clicks: 0, conversions: 0 };
    e.clicks += num(r.metrics?.clicks);
    e.conversions = round2(e.conversions + num(r.metrics?.conversions));
    o[source] = e;
    by.set(key, o);
  }
  return by;
};

const parseLandingRows = (results) => {
  const by = new Map();
  for (const r of results) {
    const url = r.landingPageView?.unexpandedFinalUrl;
    if (!url) continue;
    const key = `${r.adGroup?.id || ''}|${url}`;
    const t = by.get(key) || { googleCampaignId: r.campaign?.id ? String(r.campaign.id) : null, googleAdGroupId: r.adGroup?.id ? String(r.adGroup.id) : null, url, ...zero() };
    addMetrics(t, r.metrics);
    by.set(key, t);
  }
  return [...by.values()].map(finish);
};

// ------------------------------------------------------------------- persistence

const loadRefs = async (account) => {
  const campaigns = await GoogleCampaign.findAll({ where: { adAccountId: account.id }, attributes: ['id', 'googleCampaignId'] });
  const campaignRef = new Map(campaigns.map((c) => [String(c.googleCampaignId), c.id]));
  const adGroups = campaigns.length ? await GoogleAdGroup.findAll({ where: { campaignId: campaigns.map((c) => c.id) }, attributes: ['id', 'googleAdGroupId', 'campaignId'] }) : [];
  const adGroupRef = new Map(adGroups.map((g) => [String(g.googleAdGroupId), { id: g.id, campaignId: g.campaignId }]));
  const ads = adGroups.length ? await GoogleAd.findAll({ where: { adGroupId: adGroups.map((g) => g.id) }, attributes: ['id', 'googleAdId', 'adGroupId'] }) : [];
  const adRef = new Map(ads.map((a) => [`${a.adGroupId}:${a.googleAdId}`, a.id]));
  return { campaignRef, adGroupRef, adRef };
};

const metricFields = ['impressions', 'clicks', 'cost', 'conversions', 'conversionsValue', 'windowDays', 'syncedAt'];

// Saves the new window, THEN removes rows left over from earlier windows - so a failed save never wipes what was there.
const replaceWindow = async (Model, rows, { account, windowDays, syncedAt, updateFields }) => {
  for (let i = 0; i < rows.length; i += CHUNK) await Model.bulkCreate(rows.slice(i, i + CHUNK), { updateOnDuplicate: updateFields });
  await Model.destroy({ where: { adAccountId: account.id, windowDays, syncedAt: { [Op.lt]: syncedAt } } });
  return rows.length;
};

const lastSync = async (account) => {
  const times = await Promise.all([GoogleAdPerformance, GoogleSearchTerm, GoogleAssetPerformance].map((M) => M.max('syncedAt', { where: { adAccountId: account.id } })));
  const valid = times.filter(Boolean).map((t) => new Date(t).getTime());
  return valid.length ? new Date(Math.max(...valid)) : null;
};

// Pulls all four reports for one account. `post(body)` runs a GAQL query and resolves to the response body. Never throws: each pull reports its own error.
const syncGranularReporting = async ({ post, account, now = new Date(), force = false }) => {
  if (!force) {
    const last = await lastSync(account);
    if (last && now - last < MIN_HOURS_BETWEEN_SYNCS * 36e5) return { skipped: true, lastSyncedAt: last };
  }
  const w = windowDates(now);
  const syncedAt = new Date(now);
  const base = { organizationId: account.organizationId, adAccountId: account.id, windowDays: WINDOW_DAYS, syncedAt };
  const refs = await loadRefs(account);
  const out = { windowDays: WINDOW_DAYS, from: w.from, to: w.to, ads: 0, assets: 0, searchTerms: 0, landingPages: 0, errors: {} };
  const attempt = async (name, fn) => {
    try {
      out[name] = await fn();
    } catch (err) {
      out.errors[name] = err.response?.data?.error?.message || err.response?.data?.message || err.message;
      console.error(`[googleReporting] ${name} pull failed for ad account ${account.id}:`, out.errors[name]);
    }
  };
  const adId = (r) => {
    const g = refs.adGroupRef.get(r.googleAdGroupId);
    return g ? refs.adRef.get(`${g.id}:${r.googleAdId}`) : null;
  };

  await attempt('ads', async () => {
    const rows = parseAdRows(await searchAll(post, QUERIES.ads(w))).map((r) => ({ ...base, googleAdRef: adId(r), windowStart: w.from, windowEnd: w.to, ...r })).filter((r) => r.googleAdRef);
    return replaceWindow(GoogleAdPerformance, rows.map(({ googleAdGroupId, googleAdId, ...r }) => r), { account, windowDays: WINDOW_DAYS, syncedAt, updateFields: ['windowStart', 'windowEnd', ...metricFields] });
  });

  await attempt('assets', async () => {
    const rows = parseAssetRows(await searchAll(post, QUERIES.assets(w))).map((r) => ({ ...base, googleAdRef: adId(r), ...r })).filter((r) => r.googleAdRef);
    return replaceWindow(GoogleAssetPerformance, rows.map(({ googleAdGroupId, googleAdId, ...r }) => r), { account, windowDays: WINDOW_DAYS, syncedAt, updateFields: ['text', 'pinnedField', 'performanceLabel', 'enabled', ...metricFields] });
  });

  await attempt('searchTerms', async () => {
    const core = parseSearchTermRows(await searchAll(post, QUERIES.searchTerms(w)));
    // enrichment: separate, segmented, and optional - a failure here must not lose the core rows
    let triggers = new Map();
    let sources = new Map();
    try { triggers = parseTriggerRows(await searchAll(post, QUERIES.triggers(w))); } catch (err) { out.errors.triggers = err.message; }
    try { sources = parseSourceRows(await searchAll(post, QUERIES.sources(w))); } catch (err) { out.errors.matchSources = err.message; }
    const rows = [];
    for (const r of core) {
      const g = refs.adGroupRef.get(r.googleAdGroupId);
      const campaignRef = refs.campaignRef.get(r.googleCampaignId);
      if (!g || !campaignRef) continue;
      const key = `${r.googleAdGroupId}|${r.term}`;
      const { googleAdGroupId, googleCampaignId, ...rest } = r;
      rows.push({ ...base, googleCampaignRef: campaignRef, googleAdGroupRef: g.id, termHash: sha1(r.term), triggerKeywords: triggers.get(key) || null, matchSources: sources.get(key) || null, ...rest });
    }
    return replaceWindow(GoogleSearchTerm, rows, { account, windowDays: WINDOW_DAYS, syncedAt, updateFields: ['term', 'status', 'triggerKeywords', 'matchSources', ...metricFields] });
  });

  await attempt('landingPages', async () => {
    const rows = [];
    for (const r of parseLandingRows(await searchAll(post, QUERIES.landingPages(w)))) {
      const g = r.googleAdGroupId ? refs.adGroupRef.get(r.googleAdGroupId) : null;
      const { googleAdGroupId, googleCampaignId, ...rest } = r;
      rows.push({ ...base, googleCampaignRef: refs.campaignRef.get(googleCampaignId) || null, googleAdGroupRef: g?.id || null, urlHash: sha1(r.url), ...rest });
    }
    return replaceWindow(GoogleLandingPagePerformance, rows, { account, windowDays: WINDOW_DAYS, syncedAt, updateFields: ['url', ...metricFields] });
  });

  return out;
};

module.exports = {
  WINDOW_DAYS,
  QUERIES,
  windowDates,
  searchAll,
  parseAdRows,
  parseAssetRows,
  parseSearchTermRows,
  parseTriggerRows,
  parseSourceRows,
  parseLandingRows,
  syncGranularReporting,
  normTerm,
  sha1,
};
