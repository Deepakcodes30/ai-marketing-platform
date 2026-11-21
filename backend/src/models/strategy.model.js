// One saved version of a business's Strategy: the marketing section and the content section as they stood when this version was made.
// See db/migrations/...-create-strategies.js for what each column means.
module.exports = (sequelize, DataTypes) => sequelize.define(
  'Strategy',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
    version: { type: DataTypes.INTEGER, allowNull: false },
    marketingVersion: { type: DataTypes.INTEGER, allowNull: true, field: 'marketing_version' },
    contentVersion: { type: DataTypes.INTEGER, allowNull: true, field: 'content_version' },
    section: { type: DataTypes.ENUM('marketing', 'content'), allowNull: false },
    origin: { type: DataTypes.ENUM('migrated', 'generated'), allowNull: false, defaultValue: 'generated' },
    goal: { type: DataTypes.TEXT, allowNull: true },
    marketing: { type: DataTypes.JSON, allowNull: true },
    content: { type: DataTypes.JSON, allowNull: true },
    marketingAt: { type: DataTypes.DATE, allowNull: true, field: 'marketing_at' },
    contentAt: { type: DataTypes.DATE, allowNull: true, field: 'content_at' },
  },
  { tableName: 'strategies', underscored: true, timestamps: true }
);
