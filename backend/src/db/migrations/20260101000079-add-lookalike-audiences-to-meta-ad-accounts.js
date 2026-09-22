'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('meta_ad_accounts', 'lookalike_audience_ids', {
      type: Sequelize.JSON,
      allowNull: true,
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('meta_ad_accounts', 'lookalike_audience_ids');
  },
};
