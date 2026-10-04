'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    // --- draft-level controls -------------------------------------------
    // Which of Performance Max's two (and only two) strategies to bid with:
    // CONVERSIONS (count) or CONVERSION_VALUE (revenue, needs values on the
    // conversions). A choice, not a guess: only the advertiser knows whether
    // their conversions carry real values.
    await queryInterface.addColumn('google_campaign_drafts', 'bidding_focus', { type: Sequelize.STRING(30), allowNull: false, defaultValue: 'CONVERSIONS' });
    // Google's own "daily budget of at least 3x your CPA" guidance, checked
    // against the account's real history at draft time. A warning to read, not
    // a block - null means no reliable history to compare against.
    await queryInterface.addColumn('google_campaign_drafts', 'budget_advisory', { type: Sequelize.JSON, allowNull: true });

    // --- asset-group-level additions -------------------------------------
    await queryInterface.addColumn('google_campaign_draft_asset_groups', 'search_themes', { type: Sequelize.JSON, allowNull: true });
    // What happened when themes were applied after creation: {attempted, applied, failed:[{text, reason}], message}
    await queryInterface.addColumn('google_campaign_draft_asset_groups', 'signals_status', { type: Sequelize.JSON, allowNull: true });
    // True when nobody picked the images and the newest creatives were used by default.
    await queryInterface.addColumn('google_campaign_draft_asset_groups', 'images_auto_selected', { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false });

    // --- asset group reporting -------------------------------------------
    // Performance Max has no ad groups or ads, so the existing sync saw only
    // campaign totals. One row per synced asset group, with Google's own ad
    // strength and the last-30-day metrics, plus per-asset stats.
    await queryInterface.createTable('google_asset_groups', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: { type: Sequelize.INTEGER, allowNull: false },
      campaign_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'google_campaigns', key: 'id' }, onDelete: 'CASCADE' },
      google_asset_group_id: { type: Sequelize.STRING, allowNull: false },
      name: { type: Sequelize.STRING, allowNull: true },
      status: { type: Sequelize.STRING, allowNull: true },
      primary_status: { type: Sequelize.STRING, allowNull: true },
      ad_strength: { type: Sequelize.STRING, allowNull: true },
      impressions: { type: Sequelize.BIGINT, allowNull: false, defaultValue: 0 },
      clicks: { type: Sequelize.BIGINT, allowNull: false, defaultValue: 0 },
      spend: { type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
      conversions: { type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
      conversions_value: { type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
      asset_performance: { type: Sequelize.JSON, allowNull: true },
      metrics_window_days: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 30 },
      last_synced_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });
    await queryInterface.addIndex('google_asset_groups', ['campaign_id', 'google_asset_group_id'], { unique: true, name: 'uniq_google_asset_group_per_campaign' });
  },
  down: async (queryInterface) => {
    await queryInterface.dropTable('google_asset_groups');
    await queryInterface.removeColumn('google_campaign_draft_asset_groups', 'images_auto_selected');
    await queryInterface.removeColumn('google_campaign_draft_asset_groups', 'signals_status');
    await queryInterface.removeColumn('google_campaign_draft_asset_groups', 'search_themes');
    await queryInterface.removeColumn('google_campaign_drafts', 'budget_advisory');
    await queryInterface.removeColumn('google_campaign_drafts', 'bidding_focus');
  },
};
