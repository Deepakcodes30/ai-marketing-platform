const { getDashboardSummary } = require('./metaAds.service');
const { getGoogleDashboardSummary } = require('./googleAds.service');

// The real unification point both platforms feed into - rather than
// duplicating aggregation logic in the Dashboard, Weekly Report, and
// Health Score, each of those calls this one function and gets both a
// combined total and a per-platform breakdown from it.
const getCombinedAdsSummary = async (organizationId, userId) => {
  const [meta, google] = await Promise.all([
    getDashboardSummary(organizationId, userId).catch(() => null),
    getGoogleDashboardSummary(organizationId, userId).catch(() => null),
  ]);

  const hasMeta = meta && meta.campaignsWithData > 0;
  const hasGoogle = google && google.campaignsWithData > 0;
  if (!hasMeta && !hasGoogle) return null;

  const sum = (key) => (hasMeta ? Number(meta[key] || 0) : 0) + (hasGoogle ? Number(google[key] || 0) : 0);
  const safeDivide = (numerator, denominator) => (denominator > 0 ? numerator / denominator : null);

  const combined = {
    spend: sum('spend'),
    revenue: sum('revenue'),
    conversions: sum('conversions'),
    impressions: sum('impressions'),
    clicks: sum('clicks'),
    campaignsWithData: (hasMeta ? meta.campaignsWithData : 0) + (hasGoogle ? google.campaignsWithData : 0),
  };
  combined.roas = safeDivide(combined.revenue, combined.spend);
  combined.ctr = safeDivide(combined.clicks, combined.impressions) != null ? safeDivide(combined.clicks, combined.impressions) * 100 : null;
  combined.cpa = safeDivide(combined.spend, combined.conversions);

  return {
    combined,
    byPlatform: {
      meta: hasMeta ? meta : null,
      google: hasGoogle ? google : null,
    },
  };
};

// For a person who wants to see or export just one platform's numbers,
// rather than always forcing the combined view.
const getPlatformAdsSummary = async (organizationId, userId, platform) => {
  if (platform === 'meta') return getDashboardSummary(organizationId, userId);
  if (platform === 'google') return getGoogleDashboardSummary(organizationId, userId);
  throw new Error(`Unknown platform "${platform}" - expected "meta" or "google".`);
};

module.exports = { getCombinedAdsSummary, getPlatformAdsSummary };
