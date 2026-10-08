module.exports = (sequelize, DataTypes) => {
  const PostPerformance = sequelize.define(
    'PostPerformance',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      socialPostId: { type: DataTypes.INTEGER, allowNull: false, field: 'social_post_id' },
      socialAccountId: { type: DataTypes.INTEGER, allowNull: false, field: 'social_account_id' },
      platform: { type: DataTypes.STRING, allowNull: false },
      platformPostId: { type: DataTypes.STRING, allowNull: true, field: 'platform_post_id' },
      publishedAt: { type: DataTypes.DATE, allowNull: true, field: 'published_at' },
      reach: { type: DataTypes.INTEGER, allowNull: true },
      likes: { type: DataTypes.INTEGER, allowNull: true },
      comments: { type: DataTypes.INTEGER, allowNull: true },
      shares: { type: DataTypes.INTEGER, allowNull: true },
      saves: { type: DataTypes.INTEGER, allowNull: true },
      engagements: { type: DataTypes.INTEGER, allowNull: true },
      engagementRate: { type: DataTypes.DECIMAL(9, 6), allowNull: true, field: 'engagement_rate', get() { const v = this.getDataValue('engagementRate'); return v === null || v === undefined ? null : Number(v); } },
      basis: { type: DataTypes.STRING, allowNull: true },
      attributes: { type: DataTypes.JSON, allowNull: true },
      lineage: { type: DataTypes.JSON, allowNull: true },
      metricsSyncedAt: { type: DataTypes.DATE, allowNull: true, field: 'metrics_synced_at' },
      assessedAt: { type: DataTypes.DATE, allowNull: true, field: 'assessed_at' },
      verdict: { type: DataTypes.STRING, allowNull: true },
    },
    { tableName: 'post_performance', underscored: true, timestamps: true }
  );
  return PostPerformance;
};
