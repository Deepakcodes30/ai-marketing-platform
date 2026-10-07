// The real day-by-day results of a campaign, for the decisions that depend on counting days and events honestly (the optimizer's evidence gate, budget allocation, forecasts).
//
// Why this exists: the monitoring series the platform keeps (MetaCampaignInsight / GoogleAdInsight) holds one row per sync, and each row is a trailing-30-day snapshot, so adding rows
// up counts the same days many times. These rows are one per calendar day. Today is left out - a day in progress is not a result yet.
const { Op } = require('sequelize');
const { MetaCampaignDailyInsight, GoogleCampaignDailyInsight } = require('../models');

const num = (v) => Number(v || 0);
const isoDay = (d) => new Date(d).toISOString().slice(0, 10);

const loadDailySeries = async (platform, campaign, { days = 30, now = new Date() } = {}) => {
  const today = isoDay(now);
  const from = isoDay(new Date(new Date(`${today}T00:00:00Z`).getTime() - days * 864e5));
  const where = { campaignId: campaign.id, date: { [Op.gte]: from, [Op.lt]: today } };
  if (platform === 'google') {
    const rows = await GoogleCampaignDailyInsight.findAll({ where, order: [['date', 'ASC']] });
    return rows.map((r) => ({ date: String(r.date), at: `${String(r.date)}T00:00:00.000Z`, spend: num(r.spend), impressions: num(r.impressions), clicks: num(r.clicks), conversions: num(r.conversions), revenue: num(r.revenue) }));
  }
  const rows = await MetaCampaignDailyInsight.findAll({ where, order: [['date', 'ASC']] });
  // a Meta campaign counts the result it is built to produce: purchases if it has them, otherwise leads
  const purchases = rows.reduce((t, r) => t + num(r.purchases), 0);
  const leads = rows.reduce((t, r) => t + num(r.leads), 0);
  const useLeads = leads > purchases;
  return rows.map((r) => ({ date: String(r.date), at: `${String(r.date)}T00:00:00.000Z`, spend: num(r.spend), impressions: num(r.impressions), clicks: num(r.clicks), conversions: useLeads ? num(r.leads) : num(r.purchases), revenue: num(r.revenue) }));
};

module.exports = { loadDailySeries };
