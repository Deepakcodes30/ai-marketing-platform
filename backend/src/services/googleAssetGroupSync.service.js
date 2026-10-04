const { GoogleAssetGroup } = require('../models');

const MICROS = 1_000_000;
const num = (v) => Number(v || 0);

// Performance Max has no ad groups or ads, so the campaign sync only ever saw
// campaign totals. This pulls the asset-group level instead: Google's own ad
// strength, the last 30 days of metrics, and per-asset stats - using only fields
// documented on Google's asset_group and asset_group_asset reporting resources.
//
// The INVENTORY (names, status, ad strength, which assets are linked) and the
// METRICS are separate queries on purpose. A GAQL query that has both metrics
// and a date range returns only rows with activity - so a brand-new campaign's
// asset group, with no impressions yet, would disappear from the report if it
// came from the metrics query. The inventory is the source of truth for what
// exists; metrics are merged onto it, defaulting to zero.
//
// `post` runs a GAQL query and resolves to the response body. Nothing here
// throws for a missing metrics query: the inventory alone is still worth keeping.
const syncAssetGroupsForCampaign = async ({ post, organizationId, campaign }) => {
  const campaignId = Number(campaign.googleCampaignId);
  if (!Number.isFinite(campaignId)) return 0;
  const notRemoved = (resource) => `${resource}.status != 'REMOVED'`;

  const inventory = await post({
    query: `SELECT asset_group.id, asset_group.name, asset_group.status, asset_group.primary_status, asset_group.ad_strength FROM asset_group WHERE campaign.id = ${campaignId} AND ${notRemoved('asset_group')}`,
  });

  const groupMetrics = {};
  try {
    const metrics = await post({
      query: `SELECT asset_group.id, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value FROM asset_group WHERE campaign.id = ${campaignId} AND ${notRemoved('asset_group')} AND segments.date DURING LAST_30_DAYS`,
    });
    for (const row of metrics.results || []) groupMetrics[String(row.assetGroup.id)] = row.metrics || {};
  } catch (err) {
    console.error(`[googleAssetGroupSync] asset group metrics unavailable for campaign ${campaignId}:`, err.response?.data?.error?.message || err.response?.data?.message || err.message);
  }

  const assetsByGroup = {};
  try {
    const assets = await post({
      query: `SELECT asset_group.id, asset.id, asset.name, asset.type, asset.text_asset.text, asset_group_asset.field_type, asset_group_asset.primary_status FROM asset_group_asset WHERE campaign.id = ${campaignId} AND ${notRemoved('asset_group_asset')}`,
    });
    for (const row of assets.results || []) {
      const groupId = String(row.assetGroup.id);
      (assetsByGroup[groupId] = assetsByGroup[groupId] || {})[`${row.asset.id}:${row.assetGroupAsset.fieldType}`] = {
        fieldType: row.assetGroupAsset.fieldType,
        assetType: row.asset.type || null,
        label: row.asset.textAsset?.text || row.asset.name || null,
        primaryStatus: row.assetGroupAsset.primaryStatus || null,
        impressions: 0, clicks: 0, spend: 0, conversions: 0, conversionsValue: 0,
      };
    }
    const assetMetrics = await post({
      query: `SELECT asset_group.id, asset.id, asset_group_asset.field_type, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value FROM asset_group_asset WHERE campaign.id = ${campaignId} AND ${notRemoved('asset_group_asset')} AND segments.date DURING LAST_30_DAYS`,
    });
    for (const row of assetMetrics.results || []) {
      const entry = assetsByGroup[String(row.assetGroup.id)]?.[`${row.asset.id}:${row.assetGroupAsset.fieldType}`];
      if (!entry) continue;
      const m = row.metrics || {};
      Object.assign(entry, { impressions: num(m.impressions), clicks: num(m.clicks), spend: num(m.costMicros) / MICROS, conversions: num(m.conversions), conversionsValue: num(m.conversionsValue) });
    }
  } catch (err) {
    console.error(`[googleAssetGroupSync] asset stats unavailable for campaign ${campaignId}:`, err.response?.data?.error?.message || err.response?.data?.message || err.message);
  }

  const seen = [];
  for (const row of inventory.results || []) {
    const g = row.assetGroup;
    const id = String(g.id);
    seen.push(id);
    const m = groupMetrics[id] || {};
    const [record] = await GoogleAssetGroup.findOrCreate({
      where: { campaignId: campaign.id, googleAssetGroupId: id },
      defaults: { organizationId, campaignId: campaign.id, googleAssetGroupId: id },
    });
    await record.update({
      name: g.name || null,
      status: g.status || null,
      primaryStatus: g.primaryStatus || null,
      adStrength: g.adStrength || null,
      impressions: num(m.impressions),
      clicks: num(m.clicks),
      spend: num(m.costMicros) / MICROS,
      conversions: num(m.conversions),
      conversionsValue: num(m.conversionsValue),
      assetPerformance: Object.values(assetsByGroup[id] || {}).sort((a, b) => b.impressions - a.impressions).slice(0, 200),
      metricsWindowDays: 30,
      lastSyncedAt: new Date(),
    });
  }
  // An asset group removed in Google Ads should stop appearing here.
  const stale = await GoogleAssetGroup.findAll({ where: { campaignId: campaign.id } });
  for (const row of stale) if (!seen.includes(row.googleAssetGroupId)) await row.destroy();
  return seen.length;
};

module.exports = { syncAssetGroupsForCampaign };
