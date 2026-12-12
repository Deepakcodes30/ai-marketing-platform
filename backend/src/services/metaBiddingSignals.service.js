// What this ad account's own ads have achieved, for metaBidding to set a target from. Read from the daily results already synced from Meta; nothing is asked of Meta here.
const { sequelize, StoreOrder } = require('../models');
const { Op } = require('sequelize');

const DAYS = 30;
const ORDER_DAYS = 60;

// { days, spend, results, revenue, reportedOrders } or null when it cannot be read. `results` is what the objective counts: purchases, leads, or clicks.
const forAccount = async (organizationId, adAccountId, objective) => {
  try {
    const since = new Date(Date.now() - DAYS * 86400000).toISOString().slice(0, 10);
    const [row] = (await sequelize.query(
      `SELECT COALESCE(SUM(d.spend),0) spend, COALESCE(SUM(d.purchases),0) purchases, COALESCE(SUM(d.leads),0) leads, COALESCE(SUM(d.clicks),0) clicks, COALESCE(SUM(d.revenue),0) revenue
         FROM meta_campaign_daily_insights d JOIN meta_campaigns c ON c.id = d.campaign_id
        WHERE c.organization_id = ? AND c.ad_account_id = ? AND d.date >= ?`,
      { replacements: [organizationId, adAccountId, since] }
    ))[0];
    const reportedOrders = await StoreOrder.count({ where: { organizationId, metaStatus: 'sent', total: { [Op.gt]: 0 }, placedAt: { [Op.gte]: new Date(Date.now() - ORDER_DAYS * 86400000) } } });
    const results = objective === 'OUTCOME_SALES' ? Number(row.purchases) : objective === 'OUTCOME_LEADS' ? Number(row.leads) : Number(row.clicks);
    return { days: DAYS, spend: Number(row.spend), results, revenue: Number(row.revenue), reportedOrders };
  } catch (err) {
    console.error('[metaBidding] could not read past results:', err.message);
    return null;
  }
};

module.exports = { forAccount, DAYS };
