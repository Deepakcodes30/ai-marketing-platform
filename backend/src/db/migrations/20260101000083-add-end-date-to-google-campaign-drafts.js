'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('google_campaign_drafts', 'end_date', {
      type: Sequelize.DATEONLY,
      allowNull: true, // nullable at the DB level for existing rows created before this - new drafts require it via validation
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('google_campaign_drafts', 'end_date');
  },
};
