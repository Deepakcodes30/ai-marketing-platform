module.exports = (sequelize, DataTypes) => {
  const Creative = sequelize.define(
    'Creative',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      creativeType: {
        type: DataTypes.ENUM(
          'image',
          'product_creative',
          'social_post',
          'carousel',
          'ad_creative',
          'thumbnail',
          'banner'
        ),
        allowNull: false,
        field: 'creative_type',
      },
      prompt: { type: DataTypes.TEXT, allowNull: false },
      aspectRatio: { type: DataTypes.STRING, allowNull: false, field: 'aspect_ratio' },
      productName: { type: DataTypes.STRING, allowNull: true, field: 'product_name' },
      pillarName: { type: DataTypes.STRING, allowNull: true, field: 'pillar_name' },
      includeLogo: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'include_logo' },
      referenceImageUrls: { type: DataTypes.JSON, allowNull: true, field: 'reference_image_urls' },
      referenceManifest: { type: DataTypes.JSON, allowNull: true, field: 'reference_manifest' }, // every reference: role, source, whether it was sent and why not
      placement: { type: DataTypes.STRING(30), allowNull: true }, // what was asked for ('auto' or an option)
      sourceProductId: { type: DataTypes.INTEGER, allowNull: true, field: 'source_product_id' },
      imageUrl: { type: DataTypes.STRING, allowNull: true, field: 'image_url' },
      baseImageUrl: { type: DataTypes.STRING, allowNull: true, field: 'base_image_url' },
      creativeBriefId: { type: DataTypes.INTEGER, allowNull: true, field: 'creative_brief_id' },
      // set only for posts built through the brief pipeline: the text drawn on the picture ({headline, subline}) and what the quality check found
      overlay: { type: DataTypes.JSON, allowNull: true },
      quality: { type: DataTypes.JSON, allowNull: true },
      reviewed: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      revisionInstruction: { type: DataTypes.TEXT, allowNull: true, field: 'revision_instruction' },
      status: {
        type: DataTypes.ENUM('pending', 'completed', 'failed'),
        allowNull: false,
        defaultValue: 'pending',
      },
      errorMessage: { type: DataTypes.TEXT, allowNull: true, field: 'error_message' },
    },
    {
      tableName: 'creatives',
      underscored: true,
      timestamps: true,
    }
  );

  return Creative;
};
