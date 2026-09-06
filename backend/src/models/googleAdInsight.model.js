module.exports = (sequelize, DataTypes) => {
  const GoogleAdInsight = sequelize.define(
    'GoogleAdInsight',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      campaignId: { type: DataTypes.INTEGER, allowNull: false, field: 'campaign_id' },
      spend: { type: DataTypes.DECIMAL(12, 2), allowNull: true },
      impressions: { type: DataTypes.BIGINT, allowNull: true },
      clicks: { type: DataTypes.BIGINT, allowNull: true },
      ctr: { type: DataTypes.DECIMAL(8, 4), allowNull: true },
      cpc: { type: DataTypes.DECIMAL(10, 4), allowNull: true },
      conversions: { type: DataTypes.INTEGER, allowNull: true },
      conversionsValue: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'conversions_value' },
      syncedAt: { type: DataTypes.DATE, allowNull: false, field: 'synced_at' },
    },
    { tableName: 'google_ad_insights', underscored: true, timestamps: true }
  );
  return GoogleAdInsight;
};
