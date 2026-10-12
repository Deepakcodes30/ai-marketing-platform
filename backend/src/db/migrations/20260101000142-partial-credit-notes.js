'use strict';

// A payment can be refunded in several parts, and each refund needs its own credit note, so the "one credit note per payment" rule becomes "one per refund".
// (Credit note NUMBERS stay unique and gap-free.)
module.exports = {
  up: async (queryInterface, Sequelize) => {
    // Which provider notification caused this note, so a retried notification can never issue a second note for the same refund.
    await queryInterface.addColumn('billing_credit_notes', 'source_event', { type: Sequelize.STRING(120), allowNull: true });
    await queryInterface.addIndex('billing_credit_notes', ['source_event'], { name: 'ux_billing_credit_note_event', unique: true });
    await queryInterface.removeIndex('billing_credit_notes', 'ux_billing_credit_note_payment');
    await queryInterface.addIndex('billing_credit_notes', ['payment_id'], { name: 'ix_billing_credit_note_payment' });
  },
  down: async (queryInterface) => {
    await queryInterface.removeIndex('billing_credit_notes', 'ux_billing_credit_note_event');
    await queryInterface.removeColumn('billing_credit_notes', 'source_event');
    await queryInterface.removeIndex('billing_credit_notes', 'ix_billing_credit_note_payment');
    await queryInterface.addIndex('billing_credit_notes', ['payment_id'], { name: 'ux_billing_credit_note_payment', unique: true });
  },
};
