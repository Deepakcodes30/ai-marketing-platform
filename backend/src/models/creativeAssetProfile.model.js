module.exports = (sequelize, DataTypes) => {
  const CreativeAssetProfile = sequelize.define(
    'CreativeAssetProfile',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      assetType: { type: DataTypes.ENUM('creative', 'carousel', 'video'), allowNull: false, field: 'asset_type' },
      assetId: { type: DataTypes.INTEGER, allowNull: false, field: 'asset_id' },
      productId: { type: DataTypes.INTEGER, allowNull: true, field: 'product_id' },
      personaId: { type: DataTypes.INTEGER, allowNull: true, field: 'persona_id' },
      pillarName: { type: DataTypes.STRING(100), allowNull: true, field: 'pillar_name' },
      opportunityId: { type: DataTypes.INTEGER, allowNull: true, field: 'opportunity_id' },
      objective: { type: DataTypes.STRING(300), allowNull: true },
      funnelStage: { type: DataTypes.STRING(30), allowNull: true, field: 'funnel_stage' },
      hook: { type: DataTypes.TEXT, allowNull: true },
      angle: { type: DataTypes.TEXT, allowNull: true },
      offer: { type: DataTypes.STRING(300), allowNull: true },
      aspectRatio: { type: DataTypes.STRING(20), allowNull: true, field: 'aspect_ratio' },
      placements: { type: DataTypes.JSON, allowNull: true },
      visualSummary: { type: DataTypes.TEXT, allowNull: true, field: 'visual_summary' },
      brief: { type: DataTypes.JSON, allowNull: true },
      brandCompliance: { type: DataTypes.JSON, allowNull: true, field: 'brand_compliance' },
      productAccuracy: { type: DataTypes.JSON, allowNull: true, field: 'product_accuracy' },
      qualityScore: { type: DataTypes.DECIMAL(4, 2), allowNull: true, field: 'quality_score' },
      qualityStatus: { type: DataTypes.ENUM('passed', 'needs_review', 'unjudged', 'failed'), allowNull: false, defaultValue: 'unjudged', field: 'quality_status' },
      qualityNotes: { type: DataTypes.JSON, allowNull: true, field: 'quality_notes' },
      approvalStatus: { type: DataTypes.ENUM('unreviewed', 'approved', 'rejected'), allowNull: false, defaultValue: 'unreviewed', field: 'approval_status' },
      performance: { type: DataTypes.JSON, allowNull: true },
      assetVersion: { type: DataTypes.STRING(500), allowNull: true, field: 'asset_version' },
      decidedByUserId: { type: DataTypes.INTEGER, allowNull: true, field: 'decided_by_user_id' },
      decidedAt: { type: DataTypes.DATE, allowNull: true, field: 'decided_at' },
      assetCreatedAt: { type: DataTypes.DATE, allowNull: true, field: 'asset_created_at' },
    },
    { tableName: 'creative_asset_profiles', underscored: true, timestamps: true }
  );
  return CreativeAssetProfile;
};
