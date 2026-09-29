'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('idempotency_keys', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      // Deterministic per logical operation (e.g. "meta-campaign-approve-123"),
      // not a random value per attempt - the same operation retried any
      // number of times maps to the same key, which is the entire point.
      key: { type: Sequelize.STRING(255), allowNull: false, unique: true },
      status: { type: Sequelize.ENUM('pending', 'completed', 'failed'), allowNull: false, defaultValue: 'pending' },
      // The real, JSON-serializable return value of a completed operation,
      // returned again on a duplicate/retried call instead of re-executing.
      result: { type: Sequelize.JSON, allowNull: true },
      errorMessage: { type: Sequelize.TEXT, allowNull: true, field: 'error_message' },
      createdAt: { type: Sequelize.DATE, allowNull: false, field: 'created_at' },
      updatedAt: { type: Sequelize.DATE, allowNull: false, field: 'updated_at' },
    });
    await queryInterface.addIndex('idempotency_keys', ['status', 'updated_at']);
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('idempotency_keys');
  },
};
