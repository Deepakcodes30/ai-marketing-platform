module.exports = (sequelize, DataTypes) => {
  const GoogleCampaignDraft = sequelize.define(
    'GoogleCampaignDraft',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      adAccountId: { type: DataTypes.INTEGER, allowNull: false, field: 'ad_account_id' },
      googleCampaignPlanId: { type: DataTypes.INTEGER, allowNull: true, field: 'google_campaign_plan_id' },
      createdByUserId: { type: DataTypes.INTEGER, allowNull: false, field: 'created_by_user_id' },
      name: { type: DataTypes.STRING, allowNull: false },
      advertisingChannelType: { type: DataTypes.ENUM('SEARCH', 'PERFORMANCE_MAX'), allowNull: false, field: 'advertising_channel_type' },
      dailyBudget: { type: DataTypes.DECIMAL(12, 2), allowNull: false, field: 'daily_budget' },
      currency: { type: DataTypes.STRING, allowNull: false },
      endDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'end_date' },
      negativeKeywords: { type: DataTypes.JSON, allowNull: true, field: 'negative_keywords' },
      assets: { type: DataTypes.JSON, allowNull: true },
      language: { type: DataTypes.STRING, allowNull: true },
      status: { type: DataTypes.ENUM('draft', 'approved', 'failed'), allowNull: false, defaultValue: 'draft' },
      approvedByUserId: { type: DataTypes.INTEGER, allowNull: true, field: 'approved_by_user_id' },
      approvedAt: { type: DataTypes.DATE, allowNull: true, field: 'approved_at' },
      googleCampaignId: { type: DataTypes.STRING, allowNull: true, field: 'google_campaign_id' },
      googleBudgetId: { type: DataTypes.STRING, allowNull: true, field: 'google_budget_id' },
      errorMessage: { type: DataTypes.TEXT, allowNull: true, field: 'error_message' },
    },
    { tableName: 'google_campaign_drafts', underscored: true, timestamps: true }
  );
  return GoogleCampaignDraft;
};
