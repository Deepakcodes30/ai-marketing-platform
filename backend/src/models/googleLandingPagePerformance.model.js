module.exports = (sequelize, DataTypes) =>
  sequelize.define(
    'GoogleLandingPagePerformance',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      adAccountId: { type: DataTypes.INTEGER, allowNull: false, field: 'ad_account_id' },
      googleCampaignRef: { type: DataTypes.INTEGER, allowNull: true, field: 'google_campaign_ref' },
      googleAdGroupRef: { type: DataTypes.INTEGER, allowNull: true, field: 'google_ad_group_ref' },
      url: { type: DataTypes.TEXT, allowNull: false },
      urlHash: { type: DataTypes.CHAR(40), allowNull: false, field: 'url_hash' },
      impressions: { type: DataTypes.BIGINT, allowNull: true },
      clicks: { type: DataTypes.BIGINT, allowNull: true },
      cost: { type: DataTypes.DECIMAL(14, 2), allowNull: true },
      conversions: { type: DataTypes.DECIMAL(12, 2), allowNull: true },
      conversionsValue: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'conversions_value' },
      windowDays: { type: DataTypes.INTEGER, allowNull: false, field: 'window_days' },
      syncedAt: { type: DataTypes.DATE, allowNull: false, field: 'synced_at' },
    },
    { tableName: 'google_landing_page_performance', underscored: true, timestamps: true }
  );
