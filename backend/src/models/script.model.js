module.exports = (sequelize, DataTypes) => {
  const Script = sequelize.define(
    'Script',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      scriptType: {
        type: DataTypes.ENUM(
          'reels',
          'tiktok',
          'shorts',
          'ugc',
          'founder_video',
          'product_demo',
          'educational',
          'testimonial'
        ),
        allowNull: false,
        field: 'script_type',
      },
      topic: { type: DataTypes.STRING, allowNull: true },
      hook: { type: DataTypes.TEXT, allowNull: true },
      scenes: { type: DataTypes.JSON, allowNull: true },
      cta: { type: DataTypes.STRING, allowNull: true },
      estimatedLength: { type: DataTypes.STRING, allowNull: true, field: 'estimated_length' },
      pillarName: { type: DataTypes.STRING, allowNull: true, field: 'pillar_name' },
      hookId: { type: DataTypes.INTEGER, allowNull: true, field: 'hook_id' },
      opportunityId: { type: DataTypes.INTEGER, allowNull: true, field: 'opportunity_id' },
      source: {
        type: DataTypes.ENUM('manual', 'ai_generated'),
        allowNull: false,
        defaultValue: 'manual',
      },
    },
    {
      tableName: 'scripts',
      underscored: true,
      timestamps: true,
    }
  );

  return Script;
};
