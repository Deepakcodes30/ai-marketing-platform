module.exports = (sequelize, DataTypes) =>
  sequelize.define(
    'CampaignOptimizationReview',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      platform: { type: DataTypes.STRING(10), allowNull: false },
      campaignKey: { type: DataTypes.STRING(32), allowNull: false, field: 'campaign_key' },
      campaignId: { type: DataTypes.INTEGER, allowNull: true, field: 'campaign_id' },
      googleCampaignId: { type: DataTypes.INTEGER, allowNull: true, field: 'google_campaign_id' },
      outcome: { type: DataTypes.STRING(24), allowNull: false },
      outcomeSince: { type: DataTypes.DATE, allowNull: false, field: 'outcome_since' },
      reviewedAt: { type: DataTypes.DATE, allowNull: false, field: 'reviewed_at' },
      headline: { type: DataTypes.STRING, allowNull: false },
      reason: { type: DataTypes.TEXT, allowNull: true },
      checks: { type: DataTypes.JSON, allowNull: false },
      stats: { type: DataTypes.JSON, allowNull: true },
    },
    { tableName: 'campaign_optimization_reviews', underscored: true, timestamps: true }
  );
