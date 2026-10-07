module.exports = (sequelize, DataTypes) =>
  sequelize.define(
    'GoogleAssetPerformance',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      adAccountId: { type: DataTypes.INTEGER, allowNull: false, field: 'ad_account_id' },
      googleAdRef: { type: DataTypes.INTEGER, allowNull: false, field: 'google_ad_ref' },
      assetId: { type: DataTypes.STRING(32), allowNull: false, field: 'asset_id' },
      fieldType: { type: DataTypes.STRING(24), allowNull: false, field: 'field_type' },
      text: { type: DataTypes.STRING(300), allowNull: true },
      pinnedField: { type: DataTypes.STRING(40), allowNull: true, field: 'pinned_field' },
      performanceLabel: { type: DataTypes.STRING(24), allowNull: true, field: 'performance_label' },
      enabled: { type: DataTypes.BOOLEAN, allowNull: true },
      impressions: { type: DataTypes.BIGINT, allowNull: true },
      clicks: { type: DataTypes.BIGINT, allowNull: true },
      cost: { type: DataTypes.DECIMAL(14, 2), allowNull: true },
      conversions: { type: DataTypes.DECIMAL(12, 2), allowNull: true },
      conversionsValue: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'conversions_value' },
      windowDays: { type: DataTypes.INTEGER, allowNull: false, field: 'window_days' },
      syncedAt: { type: DataTypes.DATE, allowNull: false, field: 'synced_at' },
    },
    { tableName: 'google_asset_performance', underscored: true, timestamps: true }
  );
