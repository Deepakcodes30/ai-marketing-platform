'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.changeColumn('social_accounts', 'status', {
      type: Sequelize.ENUM('connected', 'paused', 'expired', 'revoked'),
      allowNull: false,
      defaultValue: 'connected',
    });
  },

  down: async (queryInterface, Sequelize) => {
    await queryInterface.changeColumn('social_accounts', 'status', {
      type: Sequelize.ENUM('connected', 'expired', 'revoked'),
      allowNull: false,
      defaultValue: 'connected',
    });
  },
};
