module.exports = (sequelize, DataTypes) =>
  sequelize.define(
    'GoogleAdPerformance',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      adAccountId: { type: DataTypes.INTEGER, allowNull: false, field: 'ad_account_id' },
      googleAdRef: { type: DataTypes.INTEGER, allowNull: false, field: 'google_ad_ref' },
      windowStart: { type: DataTypes.DATEONLY, allowNull: true, field: 'window_start' },
      windowEnd: { type: DataTypes.DATEONLY, allowNull: true, field: 'window_end' },
      impressions: { type: DataTypes.BIGINT, allowNull: true },
      clicks: { type: DataTypes.BIGINT, allowNull: true },
      cost: { type: DataTypes.DECIMAL(14, 2), allowNull: true },
      conversions: { type: DataTypes.DECIMAL(12, 2), allowNull: true },
      conversionsValue: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'conversions_value' },
      windowDays: { type: DataTypes.INTEGER, allowNull: false, field: 'window_days' },
      syncedAt: { type: DataTypes.DATE, allowNull: false, field: 'synced_at' },
    },
    { tableName: 'google_ad_performance', underscored: true, timestamps: true }
  );
