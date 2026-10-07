module.exports = (sequelize, DataTypes) =>
  sequelize.define(
    'BusinessBrainVersion',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      version: { type: DataTypes.INTEGER, allowNull: false },
      contentHash: { type: DataTypes.STRING(64), allowNull: false, field: 'content_hash' },
      contextText: { type: DataTypes.TEXT('long'), allowNull: false, field: 'context_text' },
      summary: { type: DataTypes.JSON, allowNull: true },
    },
    { tableName: 'business_brain_versions', underscored: true, timestamps: true }
  );
