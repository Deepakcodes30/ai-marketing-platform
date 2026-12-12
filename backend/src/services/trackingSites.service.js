// Where is conversion tracking known to run? The campaign review compares each ad's destination with this, because a purchase or sign-up on a site that does not have
// the tracking code is never counted, and the ad platform then has nothing to learn from.
//
//   Meta ... real data. Meta reports every website a Pixel fired on (GET /{pixel}/stats?aggregation=host, up to 7 days back, hourly buckets). That is where the Pixel
//            is installed AND working, which is what matters.
//   Google .. Google does not say where a conversion tag is installed, so this is an inference, and is worded as one: the sites the connected store's recent orders
//            came from (a store's own order page is where its tag fires). Nothing is guessed when no store is connected or it has no orders yet.
//
// Both answer { known, domains, source, ... }. known:false means "could not tell"; callers then say nothing wrong, only that this was not checked.
const axios = require('axios');
const { Op } = require('sequelize');
const env = require('../config/env');
const { MetaAdAccount, StoreConnection, StoreOrder } = require('../models');
const { decrypt } = require('../utils/tokenEncryption.util');
const { logHttpError } = require('../utils/httpErrorLog.util');
const { registrableDomain } = require('../utils/siteMatch.util');

const MARKETING_BASE = `https://graph.facebook.com/${env.meta.marketingApiVersion}`;
const DAY = 24 * 60 * 60 * 1000;
const PIXEL_WINDOW_DAYS = 6; // Meta serves at most 7 days back; a day of margin keeps the request valid
const CACHE_MS = 10 * 60 * 1000;
const MAX_PAGES = 4;
const MIN_SHARE = 0.01; // a host with under 1% of a Pixel's fires is stray traffic (a preview tool, a copied page), not where the Pixel lives
const ORDER_WINDOW_DAYS = 60;
const ORDER_SAMPLE = 200;
const MIN_ORDER_SHARE = 0.05;
// Pages that appear in store orders but are the shop platform's, not the shop's
const PLATFORM_PAGES = new Set(['shopify.com', 'shopifycs.com', 'shop.app', 'shopifyapps.com']);

const cache = new Map();
const clearCache = () => cache.clear();
const remember = (key, value) => { cache.set(key, { value, at: Date.now() }); return value; };
const recall = (key) => { const hit = cache.get(key); return hit && Date.now() - hit.at < CACHE_MS ? hit.value : null; };

// Add up each host's fires over all the hourly buckets, then keep the real ones as registrable domains.
const domainsFromPixelStats = (buckets) => {
  const byHost = new Map();
  let total = 0;
  (Array.isArray(buckets) ? buckets : []).forEach((bucket) => {
    ((bucket && bucket.data) || []).forEach((row) => {
      const domain = registrableDomain(row && row.value);
      const count = Number(row && row.count);
      if (!domain || !Number.isFinite(count) || count <= 0) return;
      byHost.set(domain, (byHost.get(domain) || 0) + count);
      total += count;
    });
  });
  if (!total) return [];
  return [...byHost.entries()].filter(([, n]) => n / total >= MIN_SHARE).sort((a, b) => b[1] - a[1]).map(([d]) => d);
};

// { known:true, domains:[...], pixelId } (domains empty = the Pixel recorded nothing in the window) | { known:false, reason }
const forMetaAccount = async (organizationId, adAccountId) => {
  if (!adAccountId) return { known: false, reason: 'no_account' };
  const account = await MetaAdAccount.unscoped().findOne({ where: { id: adAccountId, organizationId, status: 'connected' } });
  if (!account || !account.primaryPixelId) return { known: false, reason: 'no_pixel' };
  const key = `meta:${account.primaryPixelId}`;
  const cached = recall(key);
  if (cached) return cached;
  try {
    const token = decrypt(account.accessToken);
    const now = Date.now();
    const buckets = [];
    let url = `${MARKETING_BASE}/${account.primaryPixelId}/stats`;
    let params = { aggregation: 'host', start_time: Math.floor((now - PIXEL_WINDOW_DAYS * DAY) / 1000), end_time: Math.floor(now / 1000), access_token: token };
    for (let page = 0; page < MAX_PAGES && url; page += 1) {
      const res = await axios.get(url, { params, timeout: 20000 });
      buckets.push(...(res.data.data || []));
      const next = res.data.paging && res.data.paging.next;
      url = typeof next === 'string' && next.startsWith('https://graph.facebook.com/') ? next : null; // only ever follow Meta's own links
      params = undefined; // the next link already carries its own query
    }
    return remember(key, { known: true, pixelId: account.primaryPixelId, source: 'pixel', domains: domainsFromPixelStats(buckets), days: PIXEL_WINDOW_DAYS + 1 });
  } catch (err) {
    logHttpError('[trackingSites] pixel hosts not available', err, { organizationId });
    return { known: false, reason: 'unavailable' }; // not cached: try again next time
  }
};

// { known:true, domains:[...], source:'store' } | { known:false, reason }
const forStores = async (organizationId) => {
  const stores = await StoreConnection.findAll({ where: { organizationId, status: 'connected' }, attributes: ['id', 'shopDomain'] });
  if (!stores.length) return { known: false, reason: 'no_store' };
  const orders = await StoreOrder.findAll({
    where: { organizationId, storeConnectionId: stores.map((s) => s.id), placedAt: { [Op.gte]: new Date(Date.now() - ORDER_WINDOW_DAYS * DAY) } },
    attributes: ['signals'], order: [['placedAt', 'DESC']], limit: ORDER_SAMPLE,
  });
  const byHost = new Map();
  let total = 0;
  orders.forEach((o) => {
    const domain = registrableDomain(o.signals && o.signals.pageUrl);
    if (!domain || PLATFORM_PAGES.has(domain)) return;
    byHost.set(domain, (byHost.get(domain) || 0) + 1);
    total += 1;
  });
  if (!total) return { known: false, reason: 'no_orders' }; // a store with no orders yet says nothing about where its tag is
  const domains = [...byHost.entries()].filter(([, n]) => n / total >= MIN_ORDER_SHARE).sort((a, b) => b[1] - a[1]).map(([d]) => d);
  stores.forEach((s) => { const d = registrableDomain(s.shopDomain); if (d && !domains.includes(d)) domains.push(d); });
  return { known: true, source: 'store', domains };
};

const forMeta = (organizationId, adAccountId) => forMetaAccount(organizationId, adAccountId).catch(() => ({ known: false, reason: 'unavailable' }));
const forGoogle = (organizationId) => forStores(organizationId).catch(() => ({ known: false, reason: 'unavailable' }));

module.exports = { forMeta, forGoogle, domainsFromPixelStats, clearCache, PIXEL_WINDOW_DAYS };
