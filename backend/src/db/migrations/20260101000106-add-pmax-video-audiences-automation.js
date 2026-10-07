'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    // Performance Max asset group: YouTube videos [{id,title,status,note}] (optional, at most 5) and the account's existing audiences attached as signals
    // [{id,resourceName,name}].
    await queryInterface.addColumn('google_campaign_draft_asset_groups', 'youtube_videos', { type: Sequelize.JSON, allowNull: true });
    await queryInterface.addColumn('google_campaign_draft_asset_groups', 'audience_signals', { type: Sequelize.JSON, allowNull: true });
    // The explicit asset automation choice (text / enhanced video / image enhancement - all OFF unless chosen) and whether Google really holds it:
    // {choice, status:'pending|configured|failed', verified, corrected, error, configuredAt}
    await queryInterface.addColumn('google_campaign_drafts', 'asset_automation', { type: Sequelize.JSON, allowNull: true });
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('google_campaign_draft_asset_groups', 'youtube_videos');
    await queryInterface.removeColumn('google_campaign_draft_asset_groups', 'audience_signals');
    await queryInterface.removeColumn('google_campaign_drafts', 'asset_automation');
  },
};
