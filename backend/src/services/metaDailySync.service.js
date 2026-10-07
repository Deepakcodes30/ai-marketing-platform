// Day-by-day Meta campaign results. One account-level read (level=campaign, time_increment=1) covers every campaign, paged.
// First run backfills BACKFILL_DAYS; later runs re-read the last OVERLAP_DAYS, because Meta revises recent days as conversions are attributed late.
const { logHttpError } = require('../utils/httpErrorLog.util');
const axios = require('axios');
const { Op } = require('sequelize');
const env = require('../config/env');
const { MetaCampaign, MetaCampaignDailyInsight } = require('../models');

const MARKETING_BASE = `https://graph.facebook.com/${env.meta.marketingApiVersion}`;
const BACKFILL_DAYS = 90;
const OVERLAP_DAYS = 7;
const MAX_PAGES = 30;
const THROTTLE_MS = 20 * 60 * 60 * 1000;

const PURCHASE = ['purchase', 'omni_purchase', 'offsite_conversion.fb_pixel_purchase'];
const LEAD = ['lead', 'offsite_conversion.fb_pixel_lead', 'onsite_conversion.lead_grouped'];
const num = (v) => Number(v || 0);
const sumTypes = (list, types) => (Array.isArray(list) ? list.filter((a) => types.includes(a.action_type)).reduce((t, a) => t + num(a.value), 0) : 0);
const isoDay = (d) => d.toISOString().slice(0, 10);
const addDays = (iso, n) => isoDay(new Date(new Date(`${iso}T00:00:00Z`).getTime() + n * 86400000));

// Meta lists the same action under several names; take the largest single name rather than adding them (that would double count).
const biggest = (list, types) => (Array.isArray(list) ? Math.max(0, ...types.map((t) => sumTypes(list, [t]))) : 0);

const parseRows = (rows, localIdByMetaId) => {
  const out = [];
  for (const r of rows || []) {
    const campaignId = localIdByMetaId.get(String(r.campaign_id));
    if (!campaignId || !r.date_start) continue;
    out.push({
      campaignId,
      date: r.date_start,
      spend: num(r.spend),
      impressions: num(r.impressions),
      clicks: num(r.clicks),
      purchases: biggest(r.actions, PURCHASE),
      leads: biggest(r.actions, LEAD),
      revenue: biggest(r.action_values, PURCHASE),
    });
  }
  return out;
};

const fetchAll = async (account, accessToken, since, until) => {
  const rows = [];
  let res = await axios.get(`${MARKETING_BASE}/${account.metaAdAccountId}/insights`, {
    params: { level: 'campaign', time_increment: 1, time_range: JSON.stringify({ since, until }), fields: 'campaign_id,spend,impressions,clicks,actions,action_values', limit: 500, access_token: accessToken },
  });
  for (let page = 1; ; page += 1) {
    rows.push(...(res.data.data || []));
    const next = res.data.paging?.next;
    if (!next || page >= MAX_PAGES) break;
    res = await axios.get(next);
  }
  return rows;
};

// Never throws: the daily detail must not break the structural sync it follows.
const syncDailyInsights = async (account, accessToken, { now = new Date() } = {}) => {
  try {
    const campaigns = await MetaCampaign.findAll({ where: { adAccountId: account.id }, attributes: ['id', 'metaCampaignId'] });
    if (!campaigns.length) return { skipped: 'no campaigns' };
    const ids = campaigns.map((c) => c.id);
    const newest = await MetaCampaignDailyInsight.findOne({ where: { campaignId: { [Op.in]: ids } }, order: [['updatedAt', 'DESC']] });
    if (newest && now - new Date(newest.updatedAt) < THROTTLE_MS) return { skipped: 'synced recently' };
    const lastDay = await MetaCampaignDailyInsight.max('date', { where: { campaignId: { [Op.in]: ids } } });
    const until = isoDay(now);
    const since = lastDay ? addDays(String(lastDay), -OVERLAP_DAYS) : addDays(until, -BACKFILL_DAYS);
    const rows = parseRows(await fetchAll(account, accessToken, since, until), new Map(campaigns.map((c) => [String(c.metaCampaignId), c.id])));
    if (rows.length) await MetaCampaignDailyInsight.bulkCreate(rows, { updateOnDuplicate: ['spend', 'impressions', 'clicks', 'purchases', 'leads', 'revenue', 'updatedAt'] });
    return { saved: rows.length, since, until };
  } catch (err) {
    logHttpError(`[metaDailySync] failed for ad account ${account.id}:`, err);
    return { error: err.message };
  }
};

// Daily rows for one campaign, in the shape the assessment expects. `goal` picks which result counts as a conversion.
const loadDaily = async (campaignLocalId, goal) => {
  const rows = await MetaCampaignDailyInsight.findAll({ where: { campaignId: campaignLocalId }, order: [['date', 'ASC']] });
  const g = String(goal || '').toUpperCase();
  return rows.map((r) => ({
    date: String(r.date),
    impressions: num(r.impressions),
    clicks: num(r.clicks),
    cost: num(r.spend),
    conversions: g === 'LEADS' ? num(r.leads) : num(r.purchases),
    value: g === 'SALES' ? num(r.revenue) : 0,
  }));
};

const goalFromObjective = (objective) => ({ OUTCOME_SALES: 'SALES', OUTCOME_LEADS: 'LEADS', OUTCOME_TRAFFIC: 'TRAFFIC' }[objective] || null);

module.exports = { syncDailyInsights, parseRows, loadDaily, goalFromObjective, BACKFILL_DAYS, OVERLAP_DAYS };
