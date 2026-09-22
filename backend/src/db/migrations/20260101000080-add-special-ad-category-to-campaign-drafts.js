'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('campaign_drafts', 'special_ad_category', {
      type: Sequelize.STRING,
      allowNull: false,
      defaultValue: 'NONE', // existing rows created before this migration - new drafts require an explicit choice via validation, this default only covers historical data
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('campaign_drafts', 'special_ad_category');
  },
};
