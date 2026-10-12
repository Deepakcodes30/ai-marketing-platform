'use strict';

// One row per billing email that has been (or is being) sent, so a receipt, a reminder or a low-balance warning goes out once however many times the sweeper runs.
// The unique key IS the lock: a sender first inserts the row, and only the one that succeeded sends.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('billing_notifications', {
      id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true },
      organization_id: { type: Sequelize.INTEGER, allowNull: false },
      kind: { type: Sequelize.STRING(30), allowNull: false },
      dedupe_key: { type: Sequelize.STRING(80), allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });
    await queryInterface.addIndex('billing_notifications', ['organization_id', 'kind', 'dedupe_key'], { name: 'ux_billing_notification', unique: true });
  },
  down: async (queryInterface) => { await queryInterface.dropTable('billing_notifications'); },
};
