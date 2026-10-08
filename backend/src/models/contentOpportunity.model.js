module.exports = (sequelize, DataTypes) => {
  const ContentOpportunity = sequelize.define(
    'ContentOpportunity',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      contentType: { type: DataTypes.STRING, allowNull: false, field: 'content_type' },
      audience: { type: DataTypes.STRING, allowNull: false },
      painPoint: { type: DataTypes.TEXT, allowNull: false, field: 'pain_point' },
      insight: { type: DataTypes.TEXT, allowNull: false },
      angle: { type: DataTypes.TEXT, allowNull: false },
      desiredEmotion: { type: DataTypes.STRING, allowNull: false, field: 'desired_emotion' },
      businessObjective: { type: DataTypes.STRING, allowNull: false, field: 'business_objective' },
      format: { type: DataTypes.STRING, allowNull: false },
      // the carousel archetype this idea should be built as (chosen by the engine; see services/carousel/archetypes.js)
      archetype: { type: DataTypes.STRING, allowNull: true },
      evidence: { type: DataTypes.JSON, allowNull: true },
      productName: { type: DataTypes.STRING, allowNull: true, field: 'product_name' },
      pillarName: { type: DataTypes.STRING, allowNull: true, field: 'pillar_name' },
      fingerprint: { type: DataTypes.STRING, allowNull: false },
      status: { type: DataTypes.ENUM('suggested', 'approved', 'used', 'dismissed'), allowNull: false, defaultValue: 'suggested' },
      createdByUserId: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by_user_id' },
    },
    { tableName: 'content_opportunities', underscored: true, timestamps: true }
  );
  return ContentOpportunity;
};
