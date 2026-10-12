module.exports = (sequelize, DataTypes) => sequelize.define(
  'CreditLot',
  {
    id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
    organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
    source: { type: DataTypes.STRING(12), allowNull: false },
    granted: { type: DataTypes.INTEGER, allowNull: false },
    remaining: { type: DataTypes.INTEGER, allowNull: false },
    expiresAt: { type: DataTypes.DATE, allowNull: true, field: 'expires_at' },
    idempotencyKey: { type: DataTypes.STRING(120), allowNull: false, field: 'idempotency_key' },
    note: { type: DataTypes.STRING(255), allowNull: true },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
  },
  { tableName: 'credit_lots', underscored: true, timestamps: true, updatedAt: false }
);
