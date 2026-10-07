module.exports = (sequelize, DataTypes) => {
  const CampaignDraft = sequelize.define(
    'CampaignDraft',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      adAccountId: { type: DataTypes.INTEGER, allowNull: false, field: 'ad_account_id' },
      // The Page explicitly selected and validated for THIS ad account at
      // generation time - nullable at the DB level only for drafts that
      // predate this column (see the migration); every new draft is
      // required to set it at the application level.
      pageId: { type: DataTypes.INTEGER, allowNull: true, field: 'page_id' },
      campaignPlanId: { type: DataTypes.INTEGER, allowNull: true, field: 'campaign_plan_id' },
      createdByUserId: { type: DataTypes.INTEGER, allowNull: false, field: 'created_by_user_id' },
      name: { type: DataTypes.STRING, allowNull: false },
      objective: {
        type: DataTypes.ENUM('OUTCOME_AWARENESS', 'OUTCOME_TRAFFIC', 'OUTCOME_ENGAGEMENT', 'OUTCOME_LEADS', 'OUTCOME_APP_PROMOTION', 'OUTCOME_SALES'),
        allowNull: false,
      },
      currency: { type: DataTypes.STRING, allowNull: false },
      endDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'end_date' },
      specialAdCategory: { type: DataTypes.STRING, allowNull: false, defaultValue: 'NONE', field: 'special_ad_category' },
      // Only meaningful for OUTCOME_LEADS - which real Meta standard
      // event this specific campaign should optimize toward (a booking,
      // a contact form, a registration...), recommended by the AI from a
      // small, pre-approved menu and validated against the ad account's
      // real pixel history before being trusted.
      leadEventType: { type: DataTypes.STRING, allowNull: true, field: 'lead_event_type' },
      budgetStrategy: { type: DataTypes.STRING, allowNull: false, defaultValue: 'ABO', field: 'budget_strategy' },
      budgetType: { type: DataTypes.STRING, allowNull: false, defaultValue: 'DAILY', field: 'budget_type' },
      status: { type: DataTypes.ENUM('draft', 'approved', 'created', 'rejected', 'failed'), allowNull: false, defaultValue: 'draft' },
      approvedByUserId: { type: DataTypes.INTEGER, allowNull: true, field: 'approved_by_user_id' },
      approvedAt: { type: DataTypes.DATE, allowNull: true, field: 'approved_at' },
      metaCampaignId: { type: DataTypes.STRING, allowNull: true, field: 'meta_campaign_id' },
      metaCreateStartedAt: { type: DataTypes.DATE, allowNull: true, field: 'meta_create_started_at' },
      errorMessage: { type: DataTypes.TEXT, allowNull: true, field: 'error_message' },
    },
    { tableName: 'campaign_drafts', underscored: true, timestamps: true }
  );
  return CampaignDraft;
};
