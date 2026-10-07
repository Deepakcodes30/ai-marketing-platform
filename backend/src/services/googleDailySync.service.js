// Day-by-day Google campaign results, one account-level read for every campaign (paged). Mirrors metaDailySync: the first run backfills BACKFILL_DAYS, later runs re-read the last
// OVERLAP_DAYS because Google revises recent days as conversions are attributed late. These are the real days the optimizer's evidence rules and the CMO compare campaigns on.
const { logHttpError } = require('../utils/httpErrorLog.util');
const { Op } = require('sequelize');
const { GoogleCampaign, GoogleCampaignDailyInsight } = require('../models');
const { searchAll } = require('./googleReportingSync.service');

const BACKFILL_DAYS = 90;
const OVERLAP_DAYS = 7;
const THROTTLE_MS = 20 * 60 * 60 * 1000;
const num = (v) => Number(v || 0);
const isoDay = (d) => d.toISOString().slice(0, 10);
const addDays = (day, n) => isoDay(new Date(new Date(`${day}T00:00:00Z`).getTime() + n * 864e5));

const parseRows = (results, localIdByGoogleId) => {
  const out = [];
  for (const r of results || []) {
    const campaignId = localIdByGoogleId.get(String(r.campaign?.id));
    const date = r.segments?.date;
    if (!campaignId || !date) continue;
    out.push({ campaignId, date, spend: num(r.metrics?.costMicros) / 1e6, impressions: num(r.metrics?.impressions), clicks: num(r.metrics?.clicks), conversions: num(r.metrics?.conversions), revenue: num(r.metrics?.conversionsValue) });
  }
  return out;
};

// Never throws: the daily detail must not break the structural sync it follows.
const syncGoogleDailyInsights = async ({ post, account, now = new Date() }) => {
  try {
    const campaigns = await GoogleCampaign.findAll({ where: { adAccountId: account.id }, attributes: ['id', 'googleCampaignId'] });
    if (!campaigns.length) return { skipped: 'no campaigns' };
    const ids = campaigns.map((c) => c.id);
    const newest = await GoogleCampaignDailyInsight.findOne({ where: { campaignId: { [Op.in]: ids } }, order: [['updatedAt', 'DESC']] });
    if (newest && now - new Date(newest.updatedAt) < THROTTLE_MS) return { skipped: 'synced recently' };
    const lastDay = await GoogleCampaignDailyInsight.max('date', { where: { campaignId: { [Op.in]: ids } } });
    const until = isoDay(now);
    const since = lastDay ? addDays(String(lastDay), -OVERLAP_DAYS) : addDays(until, -BACKFILL_DAYS);
    const query = `SELECT campaign.id, segments.date, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions, metrics.conversions_value FROM campaign WHERE segments.date BETWEEN '${since}' AND '${until}'`;
    const rows = parseRows(await searchAll(post, query), new Map(campaigns.map((c) => [String(c.googleCampaignId), c.id])));
    if (rows.length) await GoogleCampaignDailyInsight.bulkCreate(rows, { updateOnDuplicate: ['spend', 'impressions', 'clicks', 'conversions', 'revenue', 'updatedAt'] });
    return { saved: rows.length, since, until };
  } catch (err) {
    logHttpError(`[googleDailySync] failed for ad account ${account.id}:`, err);
    return { error: err.message };
  }
};

module.exports = { syncGoogleDailyInsights, parseRows, BACKFILL_DAYS, OVERLAP_DAYS };
