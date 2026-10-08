module.exports = (sequelize, DataTypes) => {
  const CreativeBrief = sequelize.define(
    'CreativeBrief',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      opportunityId: { type: DataTypes.INTEGER, allowNull: true, field: 'opportunity_id' },
      creativeType: { type: DataTypes.STRING, allowNull: false, field: 'creative_type' },
      aspectRatio: { type: DataTypes.STRING, allowNull: true, field: 'aspect_ratio' },
      productName: { type: DataTypes.STRING, allowNull: true, field: 'product_name' },
      concept: { type: DataTypes.TEXT, allowNull: false },
      storyArc: { type: DataTypes.TEXT, allowNull: false, field: 'story_arc' },
      hook: { type: DataTypes.TEXT, allowNull: false },
      visualDirection: { type: DataTypes.JSON, allowNull: false, field: 'visual_direction' },
      typography: { type: DataTypes.JSON, allowNull: false },
      brand: { type: DataTypes.JSON, allowNull: false },
      createdByUserId: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by_user_id' },
    },
    { tableName: 'creative_briefs', underscored: true, timestamps: true }
  );
  return CreativeBrief;
};
