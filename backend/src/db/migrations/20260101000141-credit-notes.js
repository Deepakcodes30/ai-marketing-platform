'use strict';

// GST credit notes: when a paid invoice is refunded, a credit note (its own gap-free number series, per financial year) is issued against it, because a tax invoice
// cannot simply be cancelled. One credit note per refunded payment (full refunds only; partial refunds are flagged for a person to handle).
// Like invoices, these rows have no foreign key to organizations: tax records outlive a deleted business.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const T = Sequelize;
    await queryInterface.createTable('credit_note_counters', {
      financial_year: { type: T.STRING(5), primaryKey: true },
      last_seq: { type: T.INTEGER, allowNull: false, defaultValue: 0 },
    });
    await queryInterface.createTable('billing_credit_notes', {
      id: { type: T.BIGINT, primaryKey: true, autoIncrement: true },
      organization_id: { type: T.INTEGER, allowNull: false },
      invoice_id: { type: T.BIGINT, allowNull: false },
      payment_id: { type: T.BIGINT, allowNull: false },
      number: { type: T.STRING(16), allowNull: false },
      issued_at: { type: T.DATE, allowNull: false },
      total_paise: { type: T.INTEGER, allowNull: false },
      document: { type: T.JSON, allowNull: false },
      created_at: { type: T.DATE, allowNull: false, defaultValue: T.literal('CURRENT_TIMESTAMP') },
    });
    await queryInterface.addIndex('billing_credit_notes', ['number'], { name: 'ux_billing_credit_note_number', unique: true });
    await queryInterface.addIndex('billing_credit_notes', ['payment_id'], { name: 'ux_billing_credit_note_payment', unique: true });
    await queryInterface.addIndex('billing_credit_notes', ['organization_id', 'id'], { name: 'ix_billing_credit_note_org' });
  },
  down: async (queryInterface) => {
    await queryInterface.dropTable('billing_credit_notes');
    await queryInterface.dropTable('credit_note_counters');
  },
};
