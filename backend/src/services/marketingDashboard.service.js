const { InboxItem, CampaignAnomaly, OptimizationAction, MarketingHealthScore } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { getCombinedAdsSummary, getPlatformAdsSummary } = require('./adPlatforms.service');
const { getFollowerGrowth } = require('./socialGrowth.service');

const PLATFORM_SOURCE_LABEL = { meta: 'Meta Ads', google: 'Google Ads', combined: 'Meta Ads + Google Ads combined' };

// One unified view combining real data already collected across every
// connected ad platform plus Social Growth and Inbox classification -
// deliberately honest about which numbers are directly measured, which
// are reasonable proxies, and which genuinely aren't trackable yet
// without a customer data source (Phase 12) - rather than fabricating a
// number for something not really known.
//
// `platform` is optional: 'meta' or 'google' returns that platform's
// numbers alone (for platform-specific viewing/export), anything else
// (including omitted) returns the combined view across both.
const getMarketingDashboard = async (organizationId, userId, days = 30, platform = null) => {
  await assertMembership(organizationId, userId);

  const wantsSinglePlatform = platform === 'meta' || platform === 'google';

  const [adsResult, organicGrowth, leadCount, activeAnomalyCount, pendingOptimizationCount, latestHealthScore] = await Promise.all([
    wantsSinglePlatform
      ? getPlatformAdsSummary(organizationId, userId, platform).catch(() => null)
      : getCombinedAdsSummary(organizationId, userId),
    getFollowerGrowth(organizationId, days),
    InboxItem.count({ where: { organizationId, classification: 'lead' } }),
    CampaignAnomaly.count({ where: { organizationId, status: 'active' } }),
    OptimizationAction.count({ where: { organizationId, status: 'proposed' } }),
    MarketingHealthScore.findOne({ where: { organizationId }, order: [['createdAt', 'DESC']] }),
  ]);

  // Normalize the two possible shapes (a single-platform summary object,
  // or the combined-layer's {combined, byPlatform} wrapper) into one flat
  // "ads" shape the rest of this function can use without caring which
  // path was taken.
  const ads = wantsSinglePlatform ? adsResult : adsResult?.combined || null;
  const hasAdsData = ads && ads.campaignsWithData > 0;
  const sourceLabel = wantsSinglePlatform ? PLATFORM_SOURCE_LABEL[platform] : PLATFORM_SOURCE_LABEL.combined;

  return {
    daysCovered: days,
    platform: wantsSinglePlatform ? platform : 'combined',
    revenue: {
      value: hasAdsData ? ads.revenue : null,
      source: `${sourceLabel} tracked revenue`,
      note: 'Only reflects revenue tracked through connected ad platforms - not total business revenue, which needs a commerce/CRM connection (Phase 12).',
    },
    spend: { value: hasAdsData ? ads.spend : null, source: sourceLabel },
    roas: { value: hasAdsData ? ads.roas : null, source: `${sourceLabel} (revenue / spend)` },
    cac: {
      value: hasAdsData && ads.conversions > 0 ? ads.spend / ads.conversions : null,
      source: `Estimated: ${sourceLabel} spend ÷ tracked conversions`,
      note: "A proxy, not true customer acquisition cost - treats each tracked ad conversion as one acquired customer, which isn't always accurate without a real customer/order data source (Phase 12).",
    },
    leads: { value: leadCount, source: 'Social Inbox items classified as leads' },
    customers: {
      value: null,
      source: null,
      note: 'Not yet tracked - requires a connected commerce or CRM platform (Phase 12: Customer Data Integration).',
    },
    conversionRate: {
      value: hasAdsData && ads.clicks > 0 ? (ads.conversions / ads.clicks) * 100 : null,
      source: `${sourceLabel} (conversions / clicks)`,
    },
    organicGrowth: {
      value: organicGrowth.growth,
      source: `Real follower count change across connected social accounts, last ${days} days`,
      accountsWithData: organicGrowth.accountsWithData,
    },
    // Only present on the combined view - lets the frontend offer a
    // per-platform breakdown alongside the totals without a second call.
    byPlatform: wantsSinglePlatform ? null : adsResult?.byPlatform || null,
    health: {
      activeAnomalyCount,
      pendingOptimizationCount,
      latestHealthScore: latestHealthScore?.overallScore ?? null,
      healthScoreDate: latestHealthScore?.createdAt ?? null,
    },
  };
};

module.exports = { getMarketingDashboard };
