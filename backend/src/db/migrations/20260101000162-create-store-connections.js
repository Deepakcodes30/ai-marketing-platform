'use strict';

// An online store a business has connected (Shopify first; the `provider` column is what lets another store type be added later), and the paid orders
// that store sent us. Orders keep only what is needed to tell Meta about a purchase: no raw email, phone or name is stored - those are hashed on arrival.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('store_connections', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE' },
      provider: { type: Sequelize.STRING(30), allowNull: false },
      shop_domain: { type: Sequelize.STRING(255), allowNull: false },
      shop_name: { type: Sequelize.STRING(255), allowNull: true },
      access_token: { type: Sequelize.TEXT, allowNull: false },
      refresh_token: { type: Sequelize.TEXT, allowNull: true },
      token_expires_at: { type: Sequelize.DATE, allowNull: true },
      scopes: { type: Sequelize.TEXT, allowNull: true },
      status: { type: Sequelize.ENUM('connected', 'revoked'), allowNull: false, defaultValue: 'connected' },
      send_to_meta: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      connected_by_user_id: { type: Sequelize.INTEGER, allowNull: false },
      last_order_at: { type: Sequelize.DATE, allowNull: true },
      last_error: { type: Sequelize.STRING(500), allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    // One shop belongs to one workspace at a time, so an order can never be shown to (or sent for) the wrong business.
    await queryInterface.addIndex('store_connections', ['provider', 'shop_domain'], { unique: true, name: 'store_connections_shop_unique' });
    await queryInterface.addIndex('store_connections', ['organization_id']);

    await queryInterface.createTable('store_orders', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      store_connection_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'store_connections', key: 'id' }, onDelete: 'CASCADE' },
      organization_id: { type: Sequelize.INTEGER, allowNull: false },
      external_order_id: { type: Sequelize.STRING(64), allowNull: false },
      order_number: { type: Sequelize.STRING(64), allowNull: true },
      total: { type: Sequelize.DECIMAL(14, 2), allowNull: false },
      currency: { type: Sequelize.STRING(3), allowNull: false },
      placed_at: { type: Sequelize.DATE, allowNull: false },
      // hashed customer details + click ids + page + items, exactly what a conversion event needs (no readable personal data)
      signals: { type: Sequelize.JSON, allowNull: false },
      meta_status: { type: Sequelize.ENUM('pending', 'waiting', 'sent', 'failed', 'skipped'), allowNull: false, defaultValue: 'pending' },
      meta_event_id: { type: Sequelize.STRING(100), allowNull: true },
      meta_attempts: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      meta_next_attempt_at: { type: Sequelize.DATE, allowNull: true },
      meta_sent_at: { type: Sequelize.DATE, allowNull: true },
      meta_note: { type: Sequelize.STRING(300), allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    // Shopify retries a delivery; this makes the second copy of the same order a no-op.
    await queryInterface.addIndex('store_orders', ['store_connection_id', 'external_order_id'], { unique: true, name: 'store_orders_order_unique' });
    await queryInterface.addIndex('store_orders', ['meta_status', 'meta_next_attempt_at']);
    await queryInterface.addIndex('store_orders', ['organization_id', 'placed_at']);
  },
  down: async (queryInterface) => {
    await queryInterface.dropTable('store_orders');
    await queryInterface.dropTable('store_connections');
  },
};
