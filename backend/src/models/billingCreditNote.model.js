module.exports = (sequelize, DataTypes) => sequelize.define(
  'BillingCreditNote',
  {
    id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
    organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
    invoiceId: { type: DataTypes.BIGINT, allowNull: false, field: 'invoice_id' },
    paymentId: { type: DataTypes.BIGINT, allowNull: false, field: 'payment_id' },
    number: { type: DataTypes.STRING(16), allowNull: false },
    issuedAt: { type: DataTypes.DATE, allowNull: false, field: 'issued_at' },
    totalPaise: { type: DataTypes.INTEGER, allowNull: false, field: 'total_paise' },
    sourceEvent: { type: DataTypes.STRING(120), allowNull: true, field: 'source_event' },
    document: { type: DataTypes.JSON, allowNull: false },
  },
  { tableName: 'billing_credit_notes', underscored: true, timestamps: true, updatedAt: false }
);
