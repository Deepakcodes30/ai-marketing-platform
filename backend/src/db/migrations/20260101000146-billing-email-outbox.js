'use strict';

// billing_notifications becomes a durable outbox: the message is stored with the claim, so an email survives a crash or a mail outage and is retried (with a back-off)
// instead of being lost. Rows that existed before this migration were already sent, so they default to status 'sent'.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const t = 'billing_notifications';
    await queryInterface.addColumn(t, 'status', { type: Sequelize.STRING(10), allowNull: false, defaultValue: 'sent' });
    await queryInterface.addColumn(t, 'payload', { type: Sequelize.JSON, allowNull: true });
    await queryInterface.addColumn(t, 'sent_to', { type: Sequelize.JSON, allowNull: true });
    await queryInterface.addColumn(t, 'attempts', { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 });
    await queryInterface.addColumn(t, 'next_attempt_at', { type: Sequelize.DATE, allowNull: true });
    await queryInterface.addColumn(t, 'last_error', { type: Sequelize.STRING(60), allowNull: true });
    await queryInterface.addColumn(t, 'sent_at', { type: Sequelize.DATE, allowNull: true });
    await queryInterface.addIndex(t, ['status', 'next_attempt_at'], { name: 'ix_billing_notification_due' });
  },
  down: async (queryInterface) => {
    const t = 'billing_notifications';
    await queryInterface.removeIndex(t, 'ix_billing_notification_due');
    for (const c of ['sent_at', 'last_error', 'next_attempt_at', 'attempts', 'sent_to', 'payload', 'status']) await queryInterface.removeColumn(t, c);
  },
};
