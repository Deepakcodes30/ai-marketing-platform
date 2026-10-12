module.exports = (sequelize, DataTypes) => sequelize.define(
  'BillingAccount',
  {
    organizationId: { type: DataTypes.INTEGER, primaryKey: true, field: 'organization_id' },
    mode: { type: DataTypes.STRING(8), allowNull: false, defaultValue: 'default' },
    compPlanId: { type: DataTypes.INTEGER, allowNull: true, field: 'comp_plan_id' },
    compUntil: { type: DataTypes.DATE, allowNull: true, field: 'comp_until' },
    compNote: { type: DataTypes.STRING(255), allowNull: true, field: 'comp_note' },
  },
  { tableName: 'billing_accounts', underscored: true, timestamps: true }
);
