module.exports = (sequelize, DataTypes) => {
  const MetaAdSet = sequelize.define(
    'MetaAdSet',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      campaignId: { type: DataTypes.INTEGER, allowNull: false, field: 'campaign_id' },
      metaAdSetId: { type: DataTypes.STRING, allowNull: false, field: 'meta_ad_set_id' },
      name: { type: DataTypes.STRING, allowNull: true },
      status: { type: DataTypes.STRING, allowNull: true },
      dailyBudget: { type: DataTypes.DECIMAL(12, 2), allowNull: true, field: 'daily_budget' },
      optimizationGoal: { type: DataTypes.STRING, allowNull: true, field: 'optimization_goal' },
      billingEvent: { type: DataTypes.STRING, allowNull: true, field: 'billing_event' },
      targeting: { type: DataTypes.JSON, allowNull: true },
      lastSyncedAt: { type: DataTypes.DATE, allowNull: true, field: 'last_synced_at' },
    },
    { tableName: 'meta_ad_sets', underscored: true, timestamps: true }
  );
  return MetaAdSet;
};
