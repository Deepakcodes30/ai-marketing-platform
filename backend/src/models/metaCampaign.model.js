module.exports = (sequelize, DataTypes) => {
  const MetaCampaign = sequelize.define(
    'MetaCampaign',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      adAccountId: { type: DataTypes.INTEGER, allowNull: false, field: 'ad_account_id' },
      metaCampaignId: { type: DataTypes.STRING, allowNull: false, field: 'meta_campaign_id' },
      name: { type: DataTypes.STRING, allowNull: true },
      objective: { type: DataTypes.STRING, allowNull: true },
      status: { type: DataTypes.STRING, allowNull: true },
      dailyBudget: { type: DataTypes.DECIMAL(12, 2), allowNull: true, field: 'daily_budget' },
      lifetimeBudget: { type: DataTypes.DECIMAL(12, 2), allowNull: true, field: 'lifetime_budget' },
      startTime: { type: DataTypes.DATE, allowNull: true, field: 'start_time' },
      stopTime: { type: DataTypes.DATE, allowNull: true, field: 'stop_time' },
      lastSyncedAt: { type: DataTypes.DATE, allowNull: true, field: 'last_synced_at' },
    },
    { tableName: 'meta_campaigns', underscored: true, timestamps: true }
  );
  return MetaCampaign;
};
