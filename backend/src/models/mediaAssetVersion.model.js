module.exports = (sequelize, DataTypes) =>
  sequelize.define(
    'MediaAssetVersion',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false },
      assetType: { type: DataTypes.STRING(20), allowNull: false }, // 'creative' | 'carousel_slide'
      assetId: { type: DataTypes.INTEGER, allowNull: false },
      slideKey: { type: DataTypes.STRING(20), allowNull: false, defaultValue: '' },
      version: { type: DataTypes.INTEGER, allowNull: false },
      imageUrl: { type: DataTypes.TEXT, allowNull: false },
      contentSha256: { type: DataTypes.STRING(64), allowNull: true, field: 'content_sha256' },
      qualityState: { type: DataTypes.STRING(20), allowNull: false },
      reasonCodes: { type: DataTypes.JSON, allowNull: true },
      findings: { type: DataTypes.JSON, allowNull: true },
      reviewedAt: { type: DataTypes.DATE, allowNull: true },
      reviewModel: { type: DataTypes.STRING(100), allowNull: true },
    },
    { tableName: 'media_asset_versions', underscored: true, timestamps: true }
  );
