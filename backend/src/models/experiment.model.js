module.exports = (sequelize, DataTypes) =>
  sequelize.define(
    'Experiment',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      platform: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'meta' },
      name: { type: DataTypes.STRING(160), allowNull: false },
      hypothesis: { type: DataTypes.TEXT, allowNull: false },
      dimension: { type: DataTypes.STRING(48), allowNull: false },
      metric: { type: DataTypes.STRING(8), allowNull: false },
      status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'draft' },
      minDays: { type: DataTypes.INTEGER, allowNull: false, field: 'min_days' },
      maxDays: { type: DataTypes.INTEGER, allowNull: false, field: 'max_days' },
      minImpressions: { type: DataTypes.INTEGER, allowNull: false, field: 'min_impressions' },
      minEvents: { type: DataTypes.INTEGER, allowNull: false, field: 'min_events' },
      campaignId: { type: DataTypes.INTEGER, allowNull: true, field: 'campaign_id' },
      googleCampaignId: { type: DataTypes.INTEGER, allowNull: true, field: 'google_campaign_id' },
      startedAt: { type: DataTypes.DATE, allowNull: true, field: 'started_at' },
      endedAt: { type: DataTypes.DATE, allowNull: true, field: 'ended_at' },
      lastEvaluatedAt: { type: DataTypes.DATE, allowNull: true, field: 'last_evaluated_at' },
      outcome: { type: DataTypes.STRING(16), allowNull: true },
      winnerVariantId: { type: DataTypes.INTEGER, allowNull: true, field: 'winner_variant_id' },
      conclusion: { type: DataTypes.JSON, allowNull: true },
      createdByUserId: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by_user_id' },
    },
    { tableName: 'experiments', underscored: true, timestamps: true }
  );
