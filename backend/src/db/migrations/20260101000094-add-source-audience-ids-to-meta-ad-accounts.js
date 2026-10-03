'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('meta_ad_accounts', 'source_audience_ids', {
      type: Sequelize.JSON,
      allowNull: true, // keyed by source type (WEBSITE_VISITORS, PURCHASERS, ...), populated lazily as each is first used
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('meta_ad_accounts', 'source_audience_ids');
  },
};
