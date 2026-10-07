module.exports = (sequelize, DataTypes) => {
  const CampaignDraftAdSet = sequelize.define(
    'CampaignDraftAdSet',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      campaignDraftId: { type: DataTypes.INTEGER, allowNull: false, field: 'campaign_draft_id' },
      name: { type: DataTypes.STRING, allowNull: false },
      // This ad set's share of the campaign budget, in the campaign's own terms: per day when the campaign's budgetType is DAILY, in total when LIFETIME.
      // Always calculated by the backend from allocationPercent; never an AI-supplied amount.
      budgetAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, field: 'budget_amount' },
      allocationPercent: { type: DataTypes.DECIMAL(6, 2), allowNull: true, field: 'allocation_percent' },
      targeting: { type: DataTypes.JSON, allowNull: false },
      optimizationGoal: { type: DataTypes.STRING, allowNull: false, field: 'optimization_goal' },
      billingEvent: { type: DataTypes.STRING, allowNull: false, field: 'billing_event' },
      metaAdSetId: { type: DataTypes.STRING, allowNull: true, field: 'meta_ad_set_id' },
      metaCreateStartedAt: { type: DataTypes.DATE, allowNull: true, field: 'meta_create_started_at' },
      // AUTOMATIC | REELS | STORY - where this ad set's ads may be shown. A
      // placement, not a creative format; see PLACEMENT_TARGETING in the
      // campaign builder for the exact Meta positions each maps to.
      placement: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'AUTOMATIC' },
    },
    { tableName: 'campaign_draft_ad_sets', underscored: true, timestamps: true }
  );
  return CampaignDraftAdSet;
};
