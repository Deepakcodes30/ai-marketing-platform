module.exports = (sequelize, DataTypes) => sequelize.define(
  'BillingPayment',
  {
    id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
    organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
    createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
    provider: { type: DataTypes.STRING(20), allowNull: false },
    providerOrderId: { type: DataTypes.STRING(80), allowNull: false, field: 'provider_order_id' },
    providerPaymentId: { type: DataTypes.STRING(80), allowNull: true, field: 'provider_payment_id' },
    kind: { type: DataTypes.STRING(8), allowNull: false },
    item: { type: DataTypes.STRING(40), allowNull: false },
    months: { type: DataTypes.INTEGER, allowNull: true },
    credits: { type: DataTypes.INTEGER, allowNull: true },
    subtotalPaise: { type: DataTypes.INTEGER, allowNull: false, field: 'subtotal_paise' },
    cgstPaise: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'cgst_paise' },
    sgstPaise: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'sgst_paise' },
    igstPaise: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'igst_paise' },
    totalPaise: { type: DataTypes.INTEGER, allowNull: false, field: 'total_paise' },
    currency: { type: DataTypes.STRING(3), allowNull: false, defaultValue: 'INR' },
    status: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'created' },
    buyer: { type: DataTypes.JSON, allowNull: false },
    planTerms: { type: DataTypes.JSON, allowNull: true, field: 'plan_terms' }, // the plan as this checkout showed it
    paidAt: { type: DataTypes.DATE, allowNull: true, field: 'paid_at' },
    fulfilledAt: { type: DataTypes.DATE, allowNull: true, field: 'fulfilled_at' },
  },
  { tableName: 'billing_payments', underscored: true, timestamps: true }
);
