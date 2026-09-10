module.exports = (sequelize, DataTypes) => {
  const Carousel = sequelize.define(
    'Carousel',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      topic: { type: DataTypes.STRING, allowNull: false },
      pillarName: { type: DataTypes.STRING, allowNull: true, field: 'pillar_name' },
      coverHeadline: { type: DataTypes.STRING, allowNull: true, field: 'cover_headline' },
      coverSubtext: { type: DataTypes.STRING, allowNull: true, field: 'cover_subtext' },
      coverImageUrl: { type: DataTypes.STRING, allowNull: true, field: 'cover_image_url' },
      sourceProductId: { type: DataTypes.INTEGER, allowNull: true, field: 'source_product_id' },
      cta: { type: DataTypes.STRING, allowNull: true },
      slides: { type: DataTypes.JSON, allowNull: true },
      status: {
        type: DataTypes.ENUM('pending', 'completed', 'failed'),
        allowNull: false,
        defaultValue: 'pending',
      },
      errorMessage: { type: DataTypes.TEXT, allowNull: true, field: 'error_message' },
      source: {
        type: DataTypes.ENUM('manual', 'ai_generated'),
        allowNull: false,
        defaultValue: 'ai_generated',
      },
    },
    {
      tableName: 'carousels',
      underscored: true,
      timestamps: true,
    }
  );

  return Carousel;
};
