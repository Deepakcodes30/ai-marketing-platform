'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    // The advertiser's own answer to Google's EU political advertising
    // self-declaration, required on every campaign created through the
    // API (a missing value fails creation with FieldError.REQUIRED).
    // Nullable on purpose: null means "never answered" - drafts that
    // predate this column - and the app refuses to guess either way, since
    // it's a legal declaration only the advertiser can make.
    await queryInterface.addColumn('google_campaign_drafts', 'contains_eu_political_advertising', { type: Sequelize.BOOLEAN, allowNull: true });
    // Performance Max only: whether Google may send traffic to pages other
    // than the final URL. Defaults to opted OUT (true) - ad spend goes
    // where the advertiser approved, not wherever Google decides.
    await queryInterface.addColumn('google_campaign_drafts', 'url_expansion_opt_out', { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true });

    await queryInterface.createTable('google_campaign_draft_asset_groups', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      campaign_draft_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'google_campaign_drafts', key: 'id' },
        onDelete: 'CASCADE',
      },
      name: { type: Sequelize.STRING, allowNull: false },
      final_url: { type: Sequelize.TEXT, allowNull: false },
      headlines: { type: Sequelize.JSON, allowNull: false },
      long_headlines: { type: Sequelize.JSON, allowNull: false },
      descriptions: { type: Sequelize.JSON, allowNull: false },
      business_name: { type: Sequelize.STRING(25), allowNull: false },
      // Creative ids (this app's own library) whose images become the
      // landscape and square marketing images; the logo is snapshotted
      // from the brand profile at generation so a later logo change can't
      // silently alter an already-reviewed draft.
      landscape_creative_ids: { type: Sequelize.JSON, allowNull: false },
      square_creative_ids: { type: Sequelize.JSON, allowNull: false },
      logo_url: { type: Sequelize.TEXT, allowNull: false },
      google_asset_group_id: { type: Sequelize.STRING, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });
  },
  down: async (queryInterface) => {
    await queryInterface.dropTable('google_campaign_draft_asset_groups');
    await queryInterface.removeColumn('google_campaign_drafts', 'url_expansion_opt_out');
    await queryInterface.removeColumn('google_campaign_drafts', 'contains_eu_political_advertising');
  },
};
