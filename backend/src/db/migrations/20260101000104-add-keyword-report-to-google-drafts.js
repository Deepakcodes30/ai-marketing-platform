'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    // How the keyword list was built and checked: {kept, steps[], dropped[{text,group,reasons[]}], changed[], warnings[], addedFromIdeas,
    // demandChecked, thin}. Shown on the draft so a person can see what was kept, what was thrown out and why. Null for older drafts.
    await queryInterface.addColumn('google_campaign_drafts', 'keyword_report', { type: Sequelize.JSON, allowNull: true });
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('google_campaign_drafts', 'keyword_report');
  },
};
