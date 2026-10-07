module.exports = (sequelize, DataTypes) =>
  sequelize.define(
    'MetaCampaignDailyInsight',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      campaignId: { type: DataTypes.INTEGER, allowNull: false, field: 'campaign_id' },
      date: { type: DataTypes.DATEONLY, allowNull: false },
      spend: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      impressions: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 },
      clicks: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 },
      purchases: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      leads: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      revenue: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
    },
    { tableName: 'meta_campaign_daily_insights', underscored: true, timestamps: true }
  );
