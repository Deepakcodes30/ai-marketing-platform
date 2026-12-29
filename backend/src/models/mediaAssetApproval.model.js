// Append-only audit trail: rows are never updated or deleted by the app.
module.exports = (sequelize, DataTypes) =>
  sequelize.define(
    'MediaAssetApproval',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false },
      versionId: { type: DataTypes.INTEGER, allowNull: false },
      assetType: { type: DataTypes.STRING(20), allowNull: false },
      assetId: { type: DataTypes.INTEGER, allowNull: false },
      slideKey: { type: DataTypes.STRING(20), allowNull: false, defaultValue: '' },
      version: { type: DataTypes.INTEGER, allowNull: false },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      action: { type: DataTypes.STRING(10), allowNull: false }, // 'approved' | 'withdrawn'
      qualityState: { type: DataTypes.STRING(20), allowNull: false },
      findings: { type: DataTypes.JSON, allowNull: true },
    },
    { tableName: 'media_asset_approvals', underscored: true, timestamps: true, updatedAt: false }
  );
