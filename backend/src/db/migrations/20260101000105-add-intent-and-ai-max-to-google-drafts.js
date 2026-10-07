'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    // Search-intent architecture: each ad group has exactly ONE intent, and a landing page chosen for it (with the reason it was chosen).
    await queryInterface.addColumn('google_campaign_draft_ad_groups', 'intent', { type: Sequelize.STRING(32), allowNull: true });
    await queryInterface.addColumn('google_campaign_draft_ad_groups', 'landing_page_reason', { type: Sequelize.STRING(300), allowNull: true });
    // AI Max for Search: the person's explicit choice, Google's eligibility assessment, and whether the setting really took on the campaign.
    // {choice:{enabled,textCustomization,finalUrlExpansion}, assessment:{...}, status:'pending|configured|failed|not_applicable', error, verified}
    await queryInterface.addColumn('google_campaign_drafts', 'ai_max', { type: Sequelize.JSON, allowNull: true });
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('google_campaign_draft_ad_groups', 'intent');
    await queryInterface.removeColumn('google_campaign_draft_ad_groups', 'landing_page_reason');
    await queryInterface.removeColumn('google_campaign_drafts', 'ai_max');
  },
};
