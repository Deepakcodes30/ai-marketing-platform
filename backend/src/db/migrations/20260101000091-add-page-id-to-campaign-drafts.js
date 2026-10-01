'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('campaign_drafts', 'page_id', {
      type: Sequelize.INTEGER,
      allowNull: true, // existing rows have no real page selection to backfill
      references: { model: 'social_accounts', key: 'id' },
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('campaign_drafts', 'page_id');
  },
};
