module.exports = (sequelize, DataTypes) => {
  const GoogleCampaignPlan = sequelize.define(
    'GoogleCampaignPlan',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      adAccountId: { type: DataTypes.INTEGER, allowNull: true, field: 'ad_account_id' },
      createdByUserId: { type: DataTypes.INTEGER, allowNull: false, field: 'created_by_user_id' },
      goalDescription: { type: DataTypes.TEXT, allowNull: false, field: 'goal_description' },
      budgetAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, field: 'budget_amount' },
      budgetCurrency: { type: DataTypes.STRING, allowNull: false, field: 'budget_currency' },
      recommendedChannelType: { type: DataTypes.ENUM('SEARCH', 'PERFORMANCE_MAX'), allowNull: false, field: 'recommended_channel_type' },
      adGroupStructure: { type: DataTypes.TEXT, allowNull: true, field: 'ad_group_structure' },
      budgetAllocation: { type: DataTypes.TEXT, allowNull: true, field: 'budget_allocation' },
      keywordRecommendations: { type: DataTypes.JSON, allowNull: true, field: 'keyword_recommendations' },
      adCopyStrategy: { type: DataTypes.TEXT, allowNull: true, field: 'ad_copy_strategy' },
      testingStrategy: { type: DataTypes.TEXT, allowNull: true, field: 'testing_strategy' },
      reasoning: { type: DataTypes.TEXT, allowNull: true },
      businessBrainVersion: { type: DataTypes.INTEGER, allowNull: true, field: 'business_brain_version' },
      strategyVersion: { type: DataTypes.INTEGER, allowNull: true, field: 'strategy_version' },
    },
    { tableName: 'google_campaign_plans', underscored: true, timestamps: true }
  );
  return GoogleCampaignPlan;
};
