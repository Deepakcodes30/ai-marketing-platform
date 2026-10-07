module.exports = (sequelize, DataTypes) =>
  sequelize.define(
    'CampaignAssessment',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      platform: { type: DataTypes.STRING(10), allowNull: false },
      targetType: { type: DataTypes.STRING(32), allowNull: false, field: 'target_type' },
      targetId: { type: DataTypes.INTEGER, allowNull: false, field: 'target_id' },
      campaignResource: { type: DataTypes.STRING(255), allowNull: true, field: 'campaign_resource' },
      goal: { type: DataTypes.STRING(20), allowNull: true },
      windowDays: { type: DataTypes.INTEGER, allowNull: false, field: 'window_days' },
      metric: { type: DataTypes.STRING(12), allowNull: true },
      verdict: { type: DataTypes.STRING(14), allowNull: false },
      z: { type: DataTypes.DECIMAL(8, 2), allowNull: true },
      detail: { type: DataTypes.JSON, allowNull: false },
      learningsApplied: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'learnings_applied' },
      learningsUpdatedAt: { type: DataTypes.DATE, allowNull: true, field: 'learnings_updated_at' },
      assessedAt: { type: DataTypes.DATE, allowNull: false, field: 'assessed_at' },
    },
    { tableName: 'campaign_assessments', underscored: true, timestamps: true }
  );
