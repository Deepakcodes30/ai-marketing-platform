module.exports = (sequelize, DataTypes) => {
  const CampaignDraft = sequelize.define(
    'CampaignDraft',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      adAccountId: { type: DataTypes.INTEGER, allowNull: false, field: 'ad_account_id' },
      campaignPlanId: { type: DataTypes.INTEGER, allowNull: true, field: 'campaign_plan_id' },
      createdByUserId: { type: DataTypes.INTEGER, allowNull: false, field: 'created_by_user_id' },
      name: { type: DataTypes.STRING, allowNull: false },
      objective: {
        type: DataTypes.ENUM('OUTCOME_AWARENESS', 'OUTCOME_TRAFFIC', 'OUTCOME_ENGAGEMENT', 'OUTCOME_LEADS', 'OUTCOME_APP_PROMOTION', 'OUTCOME_SALES'),
        allowNull: false,
      },
      currency: { type: DataTypes.STRING, allowNull: false },
      status: { type: DataTypes.ENUM('draft', 'approved', 'created', 'rejected', 'failed'), allowNull: false, defaultValue: 'draft' },
      approvedByUserId: { type: DataTypes.INTEGER, allowNull: true, field: 'approved_by_user_id' },
      approvedAt: { type: DataTypes.DATE, allowNull: true, field: 'approved_at' },
      metaCampaignId: { type: DataTypes.STRING, allowNull: true, field: 'meta_campaign_id' },
      errorMessage: { type: DataTypes.TEXT, allowNull: true, field: 'error_message' },
    },
    { tableName: 'campaign_drafts', underscored: true, timestamps: true }
  );
  return CampaignDraft;
};
