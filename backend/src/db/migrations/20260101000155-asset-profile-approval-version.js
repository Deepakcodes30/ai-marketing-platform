'use strict';

// Phase 4. A person's approval or rejection of an asset applies to the picture they looked at. `asset_version` records which picture that was (its file address),
// so when an asset is regenerated or revised the old decision is dropped instead of silently carrying over to different content.
// Also records who decided and when, so a campaign can say "approved by ...".
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('creative_asset_profiles', 'asset_version', { type: Sequelize.STRING(500), allowNull: true });
    await queryInterface.addColumn('creative_asset_profiles', 'decided_by_user_id', { type: Sequelize.INTEGER, allowNull: true });
    await queryInterface.addColumn('creative_asset_profiles', 'decided_at', { type: Sequelize.DATE, allowNull: true });
    // Why each asset was put in a campaign: who chose it (the AI, a person, or the automatic default), how it ranked and its quality/approval at that moment.
    await queryInterface.addColumn('campaign_draft_ads', 'creative_selection', { type: Sequelize.JSON, allowNull: true });
    await queryInterface.addColumn('google_campaign_draft_asset_groups', 'creative_selection', { type: Sequelize.JSON, allowNull: true });
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('google_campaign_draft_asset_groups', 'creative_selection');
    await queryInterface.removeColumn('campaign_draft_ads', 'creative_selection');
    await queryInterface.removeColumn('creative_asset_profiles', 'decided_at');
    await queryInterface.removeColumn('creative_asset_profiles', 'decided_by_user_id');
    await queryInterface.removeColumn('creative_asset_profiles', 'asset_version');
  },
};
