module.exports = (sequelize, DataTypes) => sequelize.define(
  'CreditHold',
  {
    id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
    organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
    userId: { type: DataTypes.INTEGER, allowNull: true, field: 'user_id' },
    actionKey: { type: DataTypes.STRING(60), allowNull: false, field: 'action_key' },
    amount: { type: DataTypes.INTEGER, allowNull: false },
    status: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'held' },
    allocations: { type: DataTypes.JSON, allowNull: false },
    idempotencyKey: { type: DataTypes.STRING(160), allowNull: true, field: 'idempotency_key' },
    requestId: { type: DataTypes.STRING(80), allowNull: true, field: 'request_id' },
    route: { type: DataTypes.STRING(160), allowNull: true },
    heartbeatAt: { type: DataTypes.DATE, allowNull: true, field: 'heartbeat_at' },
    operationRef: { type: DataTypes.STRING(80), allowNull: true, field: 'operation_ref' },
    settledAt: { type: DataTypes.DATE, allowNull: true, field: 'settled_at' },
  },
  { tableName: 'credit_holds', underscored: true, timestamps: true, updatedAt: false }
);
