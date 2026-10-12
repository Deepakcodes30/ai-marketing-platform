'use strict';

// Payments, prepaid plan terms, top-up packs and GST invoices (India, INR). Money is whole paise everywhere; prices are shown WITHOUT tax and GST is added at checkout.
// Like the credit ledger, these tables have no foreign keys to organizations on purpose: tax records must outlive a deleted business.
// THE PRICES SEEDED HERE ARE PLACEHOLDERS. They are business decisions - change them with `node scripts/billing-admin.js plan-price|pack-price` before anyone can really buy.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const q = queryInterface.sequelize;
    const now = new Date();
    const T = Sequelize;
    const stamp = { created_at: { type: T.DATE, allowNull: false, defaultValue: T.literal('CURRENT_TIMESTAMP') }, updated_at: { type: T.DATE, allowNull: false, defaultValue: T.literal('CURRENT_TIMESTAMP') } };

    await queryInterface.addColumn('plans', 'price_paise', { type: T.INTEGER, allowNull: true }); // per month, before GST; null = not for sale
    await q.query("UPDATE plans SET price_paise = CASE slug WHEN 'starter' THEN 99900 WHEN 'pro' THEN 299900 WHEN 'agency' THEN 999900 ELSE NULL END");

    await queryInterface.createTable('credit_packs', {
      id: { type: T.INTEGER, primaryKey: true, autoIncrement: true },
      slug: { type: T.STRING(40), allowNull: false, unique: true },
      credits: { type: T.INTEGER, allowNull: false },
      price_paise: { type: T.INTEGER, allowNull: false },
      is_active: { type: T.BOOLEAN, allowNull: false, defaultValue: true },
      ...stamp,
    });
    await queryInterface.bulkInsert('credit_packs', [
      { slug: 'pack_100', credits: 100, price_paise: 39900, is_active: true, created_at: now, updated_at: now },
      { slug: 'pack_500', credits: 500, price_paise: 169900, is_active: true, created_at: now, updated_at: now },
      { slug: 'pack_2000', credits: 2000, price_paise: 599900, is_active: true, created_at: now, updated_at: now },
    ]);

    await queryInterface.createTable('billing_profiles', {
      organization_id: { type: T.INTEGER, primaryKey: true, allowNull: false },
      legal_name: { type: T.STRING(200), allowNull: false },
      gstin: { type: T.STRING(15), allowNull: true },
      state_code: { type: T.STRING(2), allowNull: false }, // GST place of supply
      address: { type: T.STRING(500), allowNull: false },
      email: { type: T.STRING(255), allowNull: false },
      ...stamp,
    });

    await queryInterface.createTable('billing_subscriptions', {
      organization_id: { type: T.INTEGER, primaryKey: true, allowNull: false },
      plan_id: { type: T.INTEGER, allowNull: false },
      status: { type: T.STRING(10), allowNull: false }, // active | expired
      paid_through: { type: T.DATE, allowNull: false },
      last_payment_id: { type: T.BIGINT, allowNull: true },
      ...stamp,
    });
    await queryInterface.addIndex('billing_subscriptions', ['status', 'paid_through'], { name: 'ix_billing_sub_expiry' });

    await queryInterface.createTable('billing_payments', {
      id: { type: T.BIGINT, primaryKey: true, autoIncrement: true },
      organization_id: { type: T.INTEGER, allowNull: false },
      created_by: { type: T.INTEGER, allowNull: true },
      provider: { type: T.STRING(20), allowNull: false },
      provider_order_id: { type: T.STRING(80), allowNull: false },
      provider_payment_id: { type: T.STRING(80), allowNull: true },
      kind: { type: T.STRING(8), allowNull: false }, // plan | topup
      item: { type: T.STRING(40), allowNull: false }, // plan slug or pack slug
      months: { type: T.INTEGER, allowNull: true },
      credits: { type: T.INTEGER, allowNull: true },
      subtotal_paise: { type: T.INTEGER, allowNull: false },
      cgst_paise: { type: T.INTEGER, allowNull: false, defaultValue: 0 },
      sgst_paise: { type: T.INTEGER, allowNull: false, defaultValue: 0 },
      igst_paise: { type: T.INTEGER, allowNull: false, defaultValue: 0 },
      total_paise: { type: T.INTEGER, allowNull: false },
      currency: { type: T.STRING(3), allowNull: false, defaultValue: 'INR' },
      status: { type: T.STRING(10), allowNull: false, defaultValue: 'created' }, // created | paid | failed | refunded | expired | mismatch
      buyer: { type: T.JSON, allowNull: false }, // the billing details as they were when the order was made
      paid_at: { type: T.DATE, allowNull: true },
      fulfilled_at: { type: T.DATE, allowNull: true }, // when the plan / credits were actually delivered
      ...stamp,
    });
    await queryInterface.addIndex('billing_payments', ['provider', 'provider_order_id'], { name: 'ux_billing_payment_order', unique: true });
    await queryInterface.addIndex('billing_payments', ['provider', 'provider_payment_id'], { name: 'ux_billing_payment_pay', unique: true });
    await queryInterface.addIndex('billing_payments', ['organization_id', 'id'], { name: 'ix_billing_payment_org' });
    await queryInterface.addIndex('billing_payments', ['status', 'created_at'], { name: 'ix_billing_payment_status' });

    await queryInterface.createTable('invoice_counters', {
      financial_year: { type: T.STRING(5), primaryKey: true }, // 26-27
      last_seq: { type: T.INTEGER, allowNull: false, defaultValue: 0 },
    });
    await queryInterface.createTable('billing_invoices', {
      id: { type: T.BIGINT, primaryKey: true, autoIncrement: true },
      organization_id: { type: T.INTEGER, allowNull: false },
      payment_id: { type: T.BIGINT, allowNull: false },
      number: { type: T.STRING(16), allowNull: false },
      issued_at: { type: T.DATE, allowNull: false },
      total_paise: { type: T.INTEGER, allowNull: false },
      document: { type: T.JSON, allowNull: false }, // everything printed on the invoice, frozen at issue
      created_at: { type: T.DATE, allowNull: false, defaultValue: T.literal('CURRENT_TIMESTAMP') },
    });
    await queryInterface.addIndex('billing_invoices', ['number'], { name: 'ux_billing_invoice_number', unique: true });
    await queryInterface.addIndex('billing_invoices', ['payment_id'], { name: 'ux_billing_invoice_payment', unique: true });
    await queryInterface.addIndex('billing_invoices', ['organization_id', 'id'], { name: 'ix_billing_invoice_org' });

    await queryInterface.createTable('billing_webhook_events', {
      id: { type: T.BIGINT, primaryKey: true, autoIncrement: true },
      provider: { type: T.STRING(20), allowNull: false },
      event_id: { type: T.STRING(120), allowNull: false },
      type: { type: T.STRING(60), allowNull: false },
      outcome: { type: T.STRING(20), allowNull: false, defaultValue: 'received' }, // received | processed | ignored | failed
      created_at: { type: T.DATE, allowNull: false, defaultValue: T.literal('CURRENT_TIMESTAMP') },
    });
    await queryInterface.addIndex('billing_webhook_events', ['provider', 'event_id'], { name: 'ux_billing_webhook_event', unique: true });
  },
  down: async (queryInterface) => {
    for (const t of ['billing_webhook_events', 'billing_invoices', 'invoice_counters', 'billing_payments', 'billing_subscriptions', 'billing_profiles', 'credit_packs']) await queryInterface.dropTable(t);
    await queryInterface.removeColumn('plans', 'price_paise');
  },
};
