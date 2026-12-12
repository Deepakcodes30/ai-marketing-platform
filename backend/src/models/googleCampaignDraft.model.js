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
      aiMax: { type: DataTypes.JSON, allowNull: true, field: 'ai_max' },
      assetAutomation: { type: DataTypes.JSON, allowNull: true, field: 'asset_automation' },
      keywordReport: { type: DataTypes.JSON, allowNull: true, field: 'keyword_report' },
      negativeKeywordPlan: { type: DataTypes.JSON, allowNull: true, field: 'negative_keyword_plan' },
      negativeKeywords: { type: DataTypes.JSON, allowNull: true, field: 'negative_keywords' },
      assets: { type: DataTypes.JSON, allowNull: true },
      language: { type: DataTypes.STRING, allowNull: true },
      // null = never answered (a draft from before this existed). The
      // advertiser's own legal self-declaration to Google; never guessed.
      containsEuPoliticalAdvertising: { type: DataTypes.BOOLEAN, allowNull: true, field: 'contains_eu_political_advertising' },
      // Performance Max only - see the migration for why this defaults true.
      locationTargeting: { type: DataTypes.JSON, allowNull: true, field: 'location_targeting' },
      conversionSetup: { type: DataTypes.JSON, allowNull: true, field: 'conversion_setup' },
      businessGoal: { type: DataTypes.STRING(20), allowNull: true, field: 'business_goal' },
      bidding: { type: DataTypes.JSON, allowNull: true },
      // Retail Performance Max: the linked Merchant Center whose products this campaign advertises. Null = an ordinary campaign.
      merchantId: { type: DataTypes.STRING(32), allowNull: true, field: 'merchant_id' },
      merchantName: { type: DataTypes.STRING(255), allowNull: true, field: 'merchant_name' },
      feedLabel: { type: DataTypes.STRING(20), allowNull: true, field: 'feed_label' },
      retailReason: { type: DataTypes.JSON, allowNull: true, field: 'retail_reason' },
      biddingFocus: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'CONVERSIONS', field: 'bidding_focus' },
      budgetAdvisory: { type: DataTypes.JSON, allowNull: true, field: 'budget_advisory' },
      urlExpansionOptOut: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'url_expansion_opt_out' },
      // Which versions of the business's knowledge this was built from - see ai_decision_records for the full why.
      businessBrainVersion: { type: DataTypes.INTEGER, allowNull: true, field: 'business_brain_version' },
      creativeDnaVersion: { type: DataTypes.INTEGER, allowNull: true, field: 'creative_dna_version' },
      strategyVersion: { type: DataTypes.INTEGER, allowNull: true, field: 'strategy_version' },
      // The saved plan this was built from, whether it was still true then, what the build kept from it, and the optional AI review (Phase 5).
      goalDescription: { type: DataTypes.TEXT, allowNull: true, field: 'goal_description' },
      planFreshness: { type: DataTypes.JSON, allowNull: true, field: 'plan_freshness' },
      planAdherence: { type: DataTypes.JSON, allowNull: true, field: 'plan_adherence' },
      aiReview: { type: DataTypes.JSON, allowNull: true, field: 'ai_review' },
      status: { type: DataTypes.ENUM('draft', 'approved', 'approved_needs_attention', 'failed'), allowNull: false, defaultValue: 'draft' },
      approvedByUserId: { type: DataTypes.INTEGER, allowNull: true, field: 'approved_by_user_id' },
      approvedAt: { type: DataTypes.DATE, allowNull: true, field: 'approved_at' },
      googleCampaignId: { type: DataTypes.STRING, allowNull: true, field: 'google_campaign_id' },
      googleCreationRecord: { type: DataTypes.JSON, allowNull: true, field: 'google_creation_record' },
      googleBudgetId: { type: DataTypes.STRING, allowNull: true, field: 'google_budget_id' },
      errorMessage: { type: DataTypes.TEXT, allowNull: true, field: 'error_message' },
    },
    { tableName: 'google_campaign_drafts', underscored: true, timestamps: true }
  );
  return GoogleCampaignDraft;
};
