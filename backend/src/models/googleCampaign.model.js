module.exports = (sequelize, DataTypes) => {
  const GoogleCampaign = sequelize.define(
    'GoogleCampaign',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      adAccountId: { type: DataTypes.INTEGER, allowNull: false, field: 'ad_account_id' },
      googleCampaignId: { type: DataTypes.STRING, allowNull: false, field: 'google_campaign_id' },
      googleBudgetId: { type: DataTypes.STRING, allowNull: true, field: 'google_budget_id' },
      name: { type: DataTypes.STRING, allowNull: true },
      advertisingChannelType: { type: DataTypes.STRING, allowNull: true, field: 'advertising_channel_type' },
      status: { type: DataTypes.STRING, allowNull: true },
      dailyBudget: { type: DataTypes.DECIMAL(12, 2), allowNull: true, field: 'daily_budget' },
      lastSyncedAt: { type: DataTypes.DATE, allowNull: true, field: 'last_synced_at' },
    },
    { tableName: 'google_campaigns', underscored: true, timestamps: true }
  );
  return GoogleCampaign;
};
