module.exports = (sequelize, DataTypes) => {
  const CampaignPlan = sequelize.define(
    'CampaignPlan',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      adAccountId: { type: DataTypes.INTEGER, allowNull: true, field: 'ad_account_id' },
      createdByUserId: { type: DataTypes.INTEGER, allowNull: false, field: 'created_by_user_id' },
      goalDescription: { type: DataTypes.TEXT, allowNull: false, field: 'goal_description' },
      budgetAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, field: 'budget_amount' },
      budgetType: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'DAILY', field: 'budget_type' },
      budgetCurrency: { type: DataTypes.STRING, allowNull: false, field: 'budget_currency' },
      recommendedObjective: {
        type: DataTypes.ENUM(
          'OUTCOME_AWARENESS',
          'OUTCOME_TRAFFIC',
          'OUTCOME_ENGAGEMENT',
          'OUTCOME_LEADS',
          'OUTCOME_APP_PROMOTION',
          'OUTCOME_SALES'
        ),
        allowNull: false,
        field: 'recommended_objective',
      },
      campaignStructure: { type: DataTypes.TEXT, allowNull: true, field: 'campaign_structure' },
      budgetAllocation: { type: DataTypes.TEXT, allowNull: true, field: 'budget_allocation' },
      audienceRecommendations: { type: DataTypes.JSON, allowNull: true, field: 'audience_recommendations' },
      placements: { type: DataTypes.TEXT, allowNull: true },
      creativeStrategy: { type: DataTypes.TEXT, allowNull: true, field: 'creative_strategy' },
      testingStrategy: { type: DataTypes.TEXT, allowNull: true, field: 'testing_strategy' },
      reasoning: { type: DataTypes.TEXT, allowNull: true },
      businessBrainVersion: { type: DataTypes.INTEGER, allowNull: true, field: 'business_brain_version' },
      strategyVersion: { type: DataTypes.INTEGER, allowNull: true, field: 'strategy_version' },
    },
    { tableName: 'campaign_plans', underscored: true, timestamps: true }
  );
  return CampaignPlan;
};
