module.exports = (sequelize, DataTypes) => sequelize.define(
  'UsageEvent',
  {
    id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
    organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
    userId: { type: DataTypes.INTEGER, allowNull: true, field: 'user_id' },
    kind: { type: DataTypes.STRING(10), allowNull: false },
    name: { type: DataTypes.STRING(120), allowNull: false },
    status: { type: DataTypes.STRING(8), allowNull: true },
  },
  { tableName: 'usage_events', underscored: true, timestamps: true, updatedAt: false }
);
