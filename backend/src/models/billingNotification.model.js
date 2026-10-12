module.exports = (sequelize, DataTypes) => sequelize.define(
  'BillingNotification',
  {
    id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
    organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
    kind: { type: DataTypes.STRING(30), allowNull: false },
    dedupeKey: { type: DataTypes.STRING(80), allowNull: false, field: 'dedupe_key' },
  },
  { tableName: 'billing_notifications', underscored: true, timestamps: true, updatedAt: false }
);
