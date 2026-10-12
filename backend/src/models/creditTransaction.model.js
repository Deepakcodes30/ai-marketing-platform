module.exports = (sequelize, DataTypes) => sequelize.define(
  'CreditTransaction',
  {
    id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
    organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
    type: { type: DataTypes.STRING(10), allowNull: false },
    amount: { type: DataTypes.INTEGER, allowNull: false },
    lotId: { type: DataTypes.BIGINT, allowNull: true, field: 'lot_id' },
    holdId: { type: DataTypes.BIGINT, allowNull: true, field: 'hold_id' },
    actionKey: { type: DataTypes.STRING(60), allowNull: true, field: 'action_key' },
    note: { type: DataTypes.STRING(255), allowNull: true },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
  },
  { tableName: 'credit_transactions', underscored: true, timestamps: true, updatedAt: false }
);
