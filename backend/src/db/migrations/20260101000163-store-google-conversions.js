'use strict';

// Reporting store sales to Google Ads as well as Meta: which Google account and conversion action a store uses, and each order's Google status.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('store_connections', 'send_to_google', { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true });
    await queryInterface.addColumn('store_connections', 'google_ad_account_id', { type: Sequelize.INTEGER, allowNull: true });
    await queryInterface.addColumn('store_connections', 'google_conversion_action', { type: Sequelize.STRING(255), allowNull: true });
    await queryInterface.addColumn('store_connections', 'google_action_name', { type: Sequelize.STRING(255), allowNull: true });
    await queryInterface.addColumn('store_connections', 'google_action_primary', { type: Sequelize.BOOLEAN, allowNull: true });

    const statuses = Sequelize.ENUM('pending', 'waiting', 'sent', 'failed', 'skipped');
    await queryInterface.addColumn('store_orders', 'google_status', { type: statuses, allowNull: false, defaultValue: 'pending' });
    await queryInterface.addColumn('store_orders', 'google_attempts', { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 });
    await queryInterface.addColumn('store_orders', 'google_next_attempt_at', { type: Sequelize.DATE, allowNull: true });
    await queryInterface.addColumn('store_orders', 'google_sent_at', { type: Sequelize.DATE, allowNull: true });
    await queryInterface.addColumn('store_orders', 'google_note', { type: Sequelize.STRING(300), allowNull: true });
    // Orders that arrived before this existed carry no Google click id, so they can never be credited to an ad.
    await queryInterface.sequelize.query("UPDATE store_orders SET google_status = 'skipped', google_note = 'Placed before Google reporting existed.'");
    await queryInterface.addIndex('store_orders', ['google_status', 'google_next_attempt_at']);
  },
  down: async (queryInterface) => {
    await queryInterface.removeIndex('store_orders', ['google_status', 'google_next_attempt_at']);
    for (const c of ['google_note', 'google_sent_at', 'google_next_attempt_at', 'google_attempts', 'google_status']) await queryInterface.removeColumn('store_orders', c);
    for (const c of ['google_action_primary', 'google_action_name', 'google_conversion_action', 'google_ad_account_id', 'send_to_google']) await queryInterface.removeColumn('store_connections', c);
  },
};
