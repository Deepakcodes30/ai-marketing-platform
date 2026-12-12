'use strict';

// A destination link per Meta ad. Blank (NULL) means "use the business website", exactly as before, so existing drafts are unchanged.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('campaign_draft_ads', 'destination_url', { type: Sequelize.TEXT, allowNull: true });
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('campaign_draft_ads', 'destination_url');
  },
};
