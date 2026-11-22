module.exports = (sequelize, DataTypes) => {
  const Caption = sequelize.define(
    'Caption',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      platform: {
        type: DataTypes.ENUM('instagram', 'facebook', 'linkedin', 'tiktok', 'youtube'),
        allowNull: false,
      },
      topic: { type: DataTypes.STRING, allowNull: true },
      text: { type: DataTypes.TEXT, allowNull: false },
      hashtags: { type: DataTypes.JSON, allowNull: true },
      pillarName: { type: DataTypes.STRING, allowNull: true, field: 'pillar_name' },
      hookId: { type: DataTypes.INTEGER, allowNull: true, field: 'hook_id' },
      contentBatchItemId: { type: DataTypes.INTEGER, allowNull: true, field: 'content_batch_item_id' },
      qualityStatus: { type: DataTypes.ENUM('passed', 'needs_review', 'unjudged', 'failed'), allowNull: true, field: 'quality_status' },
      qualityEvaluationId: { type: DataTypes.INTEGER, allowNull: true, field: 'quality_evaluation_id' },
      generationProvenance: { type: DataTypes.JSON, allowNull: true, field: 'generation_provenance' },
      source: {
        type: DataTypes.ENUM('manual', 'ai_generated'),
        allowNull: false,
        defaultValue: 'manual',
      },
    },
    {
      tableName: 'captions',
      underscored: true,
      timestamps: true,
    }
  );

  return Caption;
};
