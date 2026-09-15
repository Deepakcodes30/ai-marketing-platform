'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('oauth_states', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      nonce: { type: Sequelize.STRING, allowNull: false, unique: true },
      used_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('oauth_states');
  },
};
