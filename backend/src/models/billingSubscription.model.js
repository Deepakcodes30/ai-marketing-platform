module.exports = (sequelize, DataTypes) => sequelize.define(
  'BillingSubscription',
  {
    organizationId: { type: DataTypes.INTEGER, primaryKey: true, field: 'organization_id' },
    planId: { type: DataTypes.INTEGER, allowNull: false, field: 'plan_id' },
    status: { type: DataTypes.STRING(10), allowNull: false },
    paidThrough: { type: DataTypes.DATE, allowNull: false, field: 'paid_through' },
    lastPaymentId: { type: DataTypes.BIGINT, allowNull: true, field: 'last_payment_id' },
  },
  { tableName: 'billing_subscriptions', underscored: true, timestamps: true }
);
