module.exports = (sequelize, DataTypes) => {
  const CampaignDraftAdSet = sequelize.define(
    'CampaignDraftAdSet',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      campaignDraftId: { type: DataTypes.INTEGER, allowNull: false, field: 'campaign_draft_id' },
      name: { type: DataTypes.STRING, allowNull: false },
      dailyBudget: { type: DataTypes.DECIMAL(12, 2), allowNull: false, field: 'daily_budget' },
      targeting: { type: DataTypes.JSON, allowNull: false },
      optimizationGoal: { type: DataTypes.STRING, allowNull: false, field: 'optimization_goal' },
      billingEvent: { type: DataTypes.STRING, allowNull: false, field: 'billing_event' },
      metaAdSetId: { type: DataTypes.STRING, allowNull: true, field: 'meta_ad_set_id' },
    },
    { tableName: 'campaign_draft_ad_sets', underscored: true, timestamps: true }
  );
  return CampaignDraftAdSet;
};
