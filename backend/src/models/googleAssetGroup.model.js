module.exports = (sequelize, DataTypes) => {
  const GoogleAssetGroup = sequelize.define(
    'GoogleAssetGroup',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      campaignId: { type: DataTypes.INTEGER, allowNull: false, field: 'campaign_id' },
      googleAssetGroupId: { type: DataTypes.STRING, allowNull: false, field: 'google_asset_group_id' },
      name: { type: DataTypes.STRING, allowNull: true },
      status: { type: DataTypes.STRING, allowNull: true },
      primaryStatus: { type: DataTypes.STRING, allowNull: true, field: 'primary_status' },
      // Google's own rating of the asset group (POOR/AVERAGE/GOOD/EXCELLENT).
      adStrength: { type: DataTypes.STRING, allowNull: true, field: 'ad_strength' },
      impressions: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 },
      clicks: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 },
      spend: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
      conversions: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
      conversionsValue: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0, field: 'conversions_value' },
      // [{fieldType, label, primaryStatus, impressions, clicks, conversions, conversionsValue, spend}]
      assetPerformance: { type: DataTypes.JSON, allowNull: true, field: 'asset_performance' },
      metricsWindowDays: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 30, field: 'metrics_window_days' },
      lastSyncedAt: { type: DataTypes.DATE, allowNull: true, field: 'last_synced_at' },
    },
    { tableName: 'google_asset_groups', underscored: true, timestamps: true }
  );
  return GoogleAssetGroup;
};
