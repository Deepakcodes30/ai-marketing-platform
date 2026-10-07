const { MetaAdSet, MetaAd, MetaAdInsight, MetaAudience, MetaCampaign } = require('../models');
const { classifyAudience } = require('./recommendationEvidence.service');

// What this business's OWN past Meta ads show for each kind of audience: how many ads, how much was spent, how many conversions, how much revenue.
// Read from the latest synced insight of every ad, grouped by what its ad set targets. Nothing here is estimated; if the account has no history of a kind, that kind is absent.
const emptyBucket = () => ({ adSets: 0, ads: 0, spend: 0, revenue: 0, conversions: 0 });

const getAudienceHistory = async (organizationId, adAccountId = null) => {
  const [audiences, campaigns] = await Promise.all([
    MetaAudience.findAll({ where: { organizationId, ...(adAccountId ? { adAccountId } : {}) } }),
    MetaCampaign.findAll({ where: { organizationId, ...(adAccountId ? { adAccountId } : {}) }, attributes: ['id'] }),
  ]);
  const subtypeById = Object.fromEntries(audiences.map((a) => [String(a.metaAudienceId), a.subtype]));
  const sizeById = Object.fromEntries(audiences.filter((a) => a.approximateCount != null).map((a) => [String(a.metaAudienceId), a.approximateCount]));
  const byKind = {};
  const campaignIds = campaigns.map((c) => c.id);
  if (campaignIds.length) {
    const adSets = await MetaAdSet.findAll({ where: { organizationId, campaignId: campaignIds } });
    const ads = adSets.length ? await MetaAd.findAll({ where: { adSetId: adSets.map((a) => a.id) } }) : [];
    const insights = ads.length ? await MetaAdInsight.findAll({ where: { adId: ads.map((a) => a.id) }, order: [['syncedAt', 'DESC']] }) : [];
    const latestByAd = new Map();
    insights.forEach((i) => { if (!latestByAd.has(i.adId)) latestByAd.set(i.adId, i); });
    const kindOfAdSet = new Map(adSets.map((a) => [a.id, classifyAudience(a.targeting, subtypeById)]));
    const countedAdSets = new Set();
    ads.forEach((ad) => {
      const insight = latestByAd.get(ad.id);
      if (!insight) return;
      const kind = kindOfAdSet.get(ad.adSetId);
      const bucket = (byKind[kind] = byKind[kind] || emptyBucket());
      if (!countedAdSets.has(ad.adSetId)) { countedAdSets.add(ad.adSetId); bucket.adSets += 1; }
      bucket.ads += 1;
      bucket.spend += Number(insight.spend || 0);
      bucket.revenue += Number(insight.revenue || 0);
      bucket.conversions += Number(insight.conversions || 0);
    });
  }
  return { byKind, subtypeById, sizeById };
};

module.exports = { getAudienceHistory };
