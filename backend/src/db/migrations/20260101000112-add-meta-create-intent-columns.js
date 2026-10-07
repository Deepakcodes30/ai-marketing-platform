'use strict';

// Resumable Meta campaign creation: a timestamp saved BEFORE each Meta call, so a crash between "Meta created it" and "we saved its ID" can be detected and healed on retry.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const ts = { type: Sequelize.DATE, allowNull: true };
    await queryInterface.addColumn('campaign_drafts', 'meta_create_started_at', ts);
    await queryInterface.addColumn('campaign_draft_ad_sets', 'meta_create_started_at', ts);
    await queryInterface.addColumn('campaign_draft_ads', 'meta_creative_started_at', ts);
    await queryInterface.addColumn('campaign_draft_ads', 'meta_ad_started_at', ts);
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('campaign_drafts', 'meta_create_started_at');
    await queryInterface.removeColumn('campaign_draft_ad_sets', 'meta_create_started_at');
    await queryInterface.removeColumn('campaign_draft_ads', 'meta_creative_started_at');
    await queryInterface.removeColumn('campaign_draft_ads', 'meta_ad_started_at');
  },
};
