module.exports = (sequelize, DataTypes) => {
  const CampaignAnomaly = sequelize.define(
    'CampaignAnomaly',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      platform: { type: DataTypes.ENUM('meta', 'google'), allowNull: false, defaultValue: 'meta' },
      campaignId: { type: DataTypes.INTEGER, allowNull: true, field: 'campaign_id' },
      googleCampaignId: { type: DataTypes.INTEGER, allowNull: true, field: 'google_campaign_id' },
      type: {
        type: DataTypes.ENUM('cpa_spike', 'ctr_drop', 'creative_fatigue', 'budget_underspend', 'budget_capped', 'tracking_problem', 'conversion_drop'),
        allowNull: false,
      },
      severity: { type: DataTypes.ENUM('low', 'medium', 'high'), allowNull: false },
      explanation: { type: DataTypes.TEXT, allowNull: false },
      supportingData: { type: DataTypes.JSON, allowNull: true, field: 'supporting_data' },
      status: { type: DataTypes.ENUM('active', 'resolved', 'dismissed'), allowNull: false, defaultValue: 'active' },
      detectedAt: { type: DataTypes.DATE, allowNull: false, field: 'detected_at' },
      resolvedAt: { type: DataTypes.DATE, allowNull: true, field: 'resolved_at' },
      recommendationText: { type: DataTypes.TEXT, allowNull: true, field: 'recommendation_text' },
      recommendedAction: {
        type: DataTypes.ENUM(
          'replace_creative',
          'pause_ad',
          'increase_budget',
          'decrease_budget',
          'shift_budget',
          'refresh_creative',
          'investigate_tracking',
          'no_action_needed'
        ),
        allowNull: true,
        field: 'recommended_action',
      },
      // { confidence, risk, evidence[], reason } - see recommendationEvidence.service
      recommendationDetail: { type: DataTypes.JSON, allowNull: true, field: 'recommendation_detail' },
      targetAdId: { type: DataTypes.INTEGER, allowNull: true, field: 'target_ad_id' },
      targetGoogleAdId: { type: DataTypes.INTEGER, allowNull: true, field: 'target_google_ad_id' },
      recommendationGeneratedAt: { type: DataTypes.DATE, allowNull: true, field: 'recommendation_generated_at' },
    },
    { tableName: 'campaign_anomalies', underscored: true, timestamps: true }
  );
  return CampaignAnomaly;
};
