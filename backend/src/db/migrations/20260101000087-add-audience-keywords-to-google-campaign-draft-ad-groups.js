'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('google_campaign_draft_ad_groups', 'audience_keywords', {
      type: Sequelize.JSON,
      allowNull: true,
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('google_campaign_draft_ad_groups', 'audience_keywords');
  },
};
