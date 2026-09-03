module.exports = (sequelize, DataTypes) => {
  const CreativeAnalysis = sequelize.define(
    'CreativeAnalysis',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      campaignDraftAdId: { type: DataTypes.INTEGER, allowNull: false, field: 'campaign_draft_ad_id' },
      hook: { type: DataTypes.STRING, allowNull: true },
      format: { type: DataTypes.STRING, allowNull: true },
      visual: { type: DataTypes.TEXT, allowNull: true },
      product: { type: DataTypes.STRING, allowNull: true },
      audience: { type: DataTypes.STRING, allowNull: true },
      message: { type: DataTypes.STRING, allowNull: true },
      ctaCategory: { type: DataTypes.STRING, allowNull: true, field: 'cta_category' },
      lengthCategory: { type: DataTypes.STRING, allowNull: true, field: 'length_category' },
      emotion: { type: DataTypes.STRING, allowNull: true },
      funnelStage: { type: DataTypes.STRING, allowNull: true, field: 'funnel_stage' },
      analyzedAt: { type: DataTypes.DATE, allowNull: false, field: 'analyzed_at' },
    },
    { tableName: 'creative_analyses', underscored: true, timestamps: true }
  );
  return CreativeAnalysis;
};
