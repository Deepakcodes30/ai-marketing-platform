const { InboxItem, CampaignAnomaly, OptimizationAction, MarketingHealthScore } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { getDashboardSummary } = require('./metaAds.service');
const { getFollowerGrowth } = require('./socialGrowth.service');

// One unified view combining real data already collected across three
// separate systems (Meta Ads, Social Growth, Inbox classification) -
// deliberately honest about which numbers are directly measured, which
// are reasonable proxies given what's connected so far, and which
// genuinely aren't trackable yet without a customer data source (Phase
// 12) - rather than fabricating a number for something not really known.
const getMarketingDashboard = async (organizationId, userId, days = 30) => {
  await assertMembership(organizationId, userId);

  const [adsSummary, organicGrowth, leadCount, activeAnomalyCount, pendingOptimizationCount, latestHealthScore] = await Promise.all([
    getDashboardSummary(organizationId, userId).catch(() => null),
    getFollowerGrowth(organizationId, days),
    InboxItem.count({ where: { organizationId, classification: 'lead' } }),
    CampaignAnomaly.count({ where: { organizationId, status: 'active' } }),
    OptimizationAction.count({ where: { organizationId, status: 'proposed' } }),
    MarketingHealthScore.findOne({ where: { organizationId }, order: [['createdAt', 'DESC']] }),
  ]);

  const hasAdsData = adsSummary && adsSummary.campaignsWithData > 0;

  return {
    daysCovered: days,
    revenue: {
      value: hasAdsData ? adsSummary.revenue : null,
      source: 'Meta Ads tracked revenue',
      note: 'Only reflects revenue tracked through connected Meta Ads campaigns - not total business revenue, which needs a commerce/CRM connection (Phase 12).',
    },
    spend: {
      value: hasAdsData ? adsSummary.spend : null,
      source: 'Meta Ads',
    },
    roas: {
      value: hasAdsData ? adsSummary.roas : null,
      source: 'Meta Ads (revenue / spend)',
    },
    cac: {
      value: hasAdsData && adsSummary.conversions > 0 ? adsSummary.spend / adsSummary.conversions : null,
      source: 'Estimated: Meta Ads spend ÷ tracked conversions',
      note: "A proxy, not true customer acquisition cost - treats each tracked ad conversion as one acquired customer, which isn't always accurate without a real customer/order data source (Phase 12).",
    },
    leads: {
      value: leadCount,
      source: 'Social Inbox items classified as leads',
    },
    customers: {
      value: null,
      source: null,
      note: 'Not yet tracked - requires a connected commerce or CRM platform (Phase 12: Customer Data Integration).',
    },
    conversionRate: {
      value: hasAdsData && adsSummary.clicks > 0 ? (adsSummary.conversions / adsSummary.clicks) * 100 : null,
      source: 'Meta Ads (conversions / clicks)',
    },
    organicGrowth: {
      value: organicGrowth.growth,
      source: `Real follower count change across connected social accounts, last ${days} days`,
      accountsWithData: organicGrowth.accountsWithData,
    },
    health: {
      activeAnomalyCount,
      pendingOptimizationCount,
      latestHealthScore: latestHealthScore?.overallScore ?? null,
      healthScoreDate: latestHealthScore?.createdAt ?? null,
    },
  };
};

module.exports = { getMarketingDashboard };
