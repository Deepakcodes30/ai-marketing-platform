'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('campaign_drafts', 'lead_event_type', {
      type: Sequelize.STRING,
      allowNull: true, // only meaningful for OUTCOME_LEADS
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('campaign_drafts', 'lead_event_type');
  },
};
