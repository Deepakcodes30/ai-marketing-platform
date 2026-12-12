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
      // Chosen by the person, never by the AI. DAILY: budgetAmount is spent per day across all ad sets. LIFETIME: budgetAmount is the total for the whole run.
      budgetType: { type: DataTypes.STRING, allowNull: false, defaultValue: 'DAILY', field: 'budget_type' },
      budgetAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'budget_amount' },
      // Which versions of the business's knowledge this was built from - see ai_decision_records for the full why.
      businessBrainVersion: { type: DataTypes.INTEGER, allowNull: true, field: 'business_brain_version' },
      creativeDnaVersion: { type: DataTypes.INTEGER, allowNull: true, field: 'creative_dna_version' },
      strategyVersion: { type: DataTypes.INTEGER, allowNull: true, field: 'strategy_version' },
      // The saved plan this was built from, whether it was still true then, what the build kept from it, and the optional AI review (Phase 5).
      goalDescription: { type: DataTypes.TEXT, allowNull: true, field: 'goal_description' },
      planFreshness: { type: DataTypes.JSON, allowNull: true, field: 'plan_freshness' },
      planAdherence: { type: DataTypes.JSON, allowNull: true, field: 'plan_adherence' },
      aiReview: { type: DataTypes.JSON, allowNull: true, field: 'ai_review' },
      // How the campaign bids. HIGHEST_VOLUME | COST_TARGET | BID_CAP | RETURN_TARGET (see metaBidding.js). The AI proposes only the intent; any number comes from this account's own results.
      bidStrategy: { type: DataTypes.STRING(40), allowNull: false, defaultValue: 'HIGHEST_VOLUME', field: 'bid_strategy' },
      bidAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: true, field: 'bid_amount' }, // the cost target or the bid cap, in the campaign's currency
      roasFloor: { type: DataTypes.DECIMAL(6, 2), allowNull: true, field: 'roas_floor' }, // the minimum return on ad spend, 2.0 = every 1 spent brings back 2
      attributionWindow: { type: DataTypes.STRING(40), allowNull: true, field: 'attribution_window' }, // null = Meta's own default window
      languages: { type: DataTypes.JSON, allowNull: true }, // [{ name, ids: [Meta locale ids] }]; empty = no language limit
      biddingReason: { type: DataTypes.JSON, allowNull: true, field: 'bidding_reason' }, // { source: 'ai'|'rules'|'person', lines: [...] }
      // Catalog sales (Advantage+ catalog ads): the catalog and product set this campaign promotes, and why. All null = an ordinary campaign.
      catalogId: { type: DataTypes.STRING(64), allowNull: true, field: 'catalog_id' },
      catalogName: { type: DataTypes.STRING(255), allowNull: true, field: 'catalog_name' },
      productSetId: { type: DataTypes.STRING(64), allowNull: true, field: 'product_set_id' },
      productSetName: { type: DataTypes.STRING(255), allowNull: true, field: 'product_set_name' },
      catalogReason: { type: DataTypes.JSON, allowNull: true, field: 'catalog_reason' }, // { source: 'ai'|'rules'|'person', lines: [...], aiWhy }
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
