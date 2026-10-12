module.exports = (sequelize, DataTypes) => sequelize.define(
  'BillingInvoice',
  {
    id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
    organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
    paymentId: { type: DataTypes.BIGINT, allowNull: false, field: 'payment_id' },
    number: { type: DataTypes.STRING(16), allowNull: false },
    issuedAt: { type: DataTypes.DATE, allowNull: false, field: 'issued_at' },
    totalPaise: { type: DataTypes.INTEGER, allowNull: false, field: 'total_paise' },
    document: { type: DataTypes.JSON, allowNull: false },
  },
  { tableName: 'billing_invoices', underscored: true, timestamps: true, updatedAt: false }
);
