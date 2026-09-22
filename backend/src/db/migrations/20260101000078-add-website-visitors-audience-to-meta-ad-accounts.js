'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('meta_ad_accounts', 'website_visitors_audience_id', {
      type: Sequelize.STRING,
      allowNull: true,
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('meta_ad_accounts', 'website_visitors_audience_id');
  },
};
