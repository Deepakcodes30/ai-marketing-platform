'use strict';

// A store platform (Shopify) can ask the app, on behalf of a shopper or a merchant, to hand over or erase what it holds. Every such request is written down here (the answer to a
// shopper's request for their data waits here for the owner to download, then is cleared), so the request can be shown to be received, done once and done in time.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('store_privacy_requests', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE' },
      store_connection_id: { type: Sequelize.INTEGER, allowNull: true },
      provider: { type: Sequelize.STRING(30), allowNull: false },
      shop_domain: { type: Sequelize.STRING(255), allowNull: false },
      kind: { type: Sequelize.ENUM('data_request', 'customer_redact', 'shop_redact'), allowNull: false },
      // what makes a repeated delivery of the same request the same request
      dedupe_key: { type: Sequelize.STRING(128), allowNull: false },
      status: { type: Sequelize.ENUM('open', 'done'), allowNull: false, defaultValue: 'open' },
      order_count: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      summary: { type: Sequelize.STRING(500), allowNull: true },
      result: { type: Sequelize.JSON, allowNull: true },
      due_at: { type: Sequelize.DATE, allowNull: false },
      completed_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('store_privacy_requests', ['provider', 'shop_domain', 'dedupe_key'], { unique: true, name: 'store_privacy_requests_unique' });
    await queryInterface.addIndex('store_privacy_requests', ['organization_id', 'created_at']);
  },
  down: async (queryInterface) => { await queryInterface.dropTable('store_privacy_requests'); },
};
