'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('videos', 'estimated_cost_usd', {
      type: Sequelize.DECIMAL(6, 3),
      allowNull: true,
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('videos', 'estimated_cost_usd');
  },
};
