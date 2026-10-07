'use strict';

// Real, granular Google reporting - the data the creative and search-term intelligence is built from. Until now only CAMPAIGN-level numbers were kept, so every
// ad in a campaign "inherited" the campaign's performance. Each table holds a rolling window (30 days) that is replaced on every sync.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const money = (p, s) => ({ type: Sequelize.DECIMAL(p, s), allowNull: true });
    const metrics = {
      impressions: { type: Sequelize.BIGINT, allowNull: true },
      clicks: { type: Sequelize.BIGINT, allowNull: true },
      cost: money(14, 2),
      conversions: money(12, 2),
      conversions_value: money(14, 2),
    };
    const base = {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: { type: Sequelize.INTEGER, allowNull: false },
      ad_account_id: { type: Sequelize.INTEGER, allowNull: false },
    };
    const stamps = { synced_at: { type: Sequelize.DATE, allowNull: false }, created_at: { type: Sequelize.DATE, allowNull: false }, updated_at: { type: Sequelize.DATE, allowNull: false } };
    const ref = (table, allowNull = false) => ({ type: Sequelize.INTEGER, allowNull, references: { model: table, key: 'id' }, onDelete: 'CASCADE' });

    // Per AD: how each ad actually performed.
    await queryInterface.createTable('google_ad_performance', {
      ...base, google_ad_ref: ref('google_ads'), window_days: { type: Sequelize.INTEGER, allowNull: false }, window_start: { type: Sequelize.DATEONLY, allowNull: true }, window_end: { type: Sequelize.DATEONLY, allowNull: true }, ...metrics, ...stamps,
    });
    await queryInterface.addIndex('google_ad_performance', ['google_ad_ref', 'window_days'], { unique: true, name: 'uq_google_ad_performance' });
    await queryInterface.addIndex('google_ad_performance', ['ad_account_id', 'synced_at'], { name: 'ix_google_ad_performance_account' });

    // Per AD x ASSET: each headline/description inside a responsive search ad, with Google's own performance label.
    await queryInterface.createTable('google_asset_performance', {
      ...base, google_ad_ref: ref('google_ads'), asset_id: { type: Sequelize.STRING(32), allowNull: false }, field_type: { type: Sequelize.STRING(24), allowNull: false }, text: { type: Sequelize.STRING(300), allowNull: true },
      pinned_field: { type: Sequelize.STRING(40), allowNull: true }, performance_label: { type: Sequelize.STRING(24), allowNull: true }, enabled: { type: Sequelize.BOOLEAN, allowNull: true }, window_days: { type: Sequelize.INTEGER, allowNull: false }, ...metrics, ...stamps,
    });
    await queryInterface.addIndex('google_asset_performance', ['google_ad_ref', 'asset_id', 'field_type', 'window_days'], { unique: true, name: 'uq_google_asset_performance' });
    await queryInterface.addIndex('google_asset_performance', ['ad_account_id', 'synced_at'], { name: 'ix_google_asset_performance_account' });

    // Per AD GROUP x SEARCH TERM: what people actually searched, and what it did.
    await queryInterface.createTable('google_search_terms', {
      ...base, google_campaign_ref: ref('google_campaigns'), google_ad_group_ref: ref('google_ad_groups'), term: { type: Sequelize.STRING(500), allowNull: false }, term_hash: { type: Sequelize.CHAR(40), allowNull: false },
      status: { type: Sequelize.STRING(20), allowNull: true }, trigger_keywords: { type: Sequelize.JSON, allowNull: true }, match_sources: { type: Sequelize.JSON, allowNull: true }, window_days: { type: Sequelize.INTEGER, allowNull: false }, ...metrics, ...stamps,
    });
    await queryInterface.addIndex('google_search_terms', ['google_ad_group_ref', 'term_hash', 'window_days'], { unique: true, name: 'uq_google_search_terms' });
    await queryInterface.addIndex('google_search_terms', ['ad_account_id', 'synced_at'], { name: 'ix_google_search_terms_account' });

    // Per AD GROUP x LANDING PAGE.
    await queryInterface.createTable('google_landing_page_performance', {
      ...base, google_campaign_ref: ref('google_campaigns', true), google_ad_group_ref: ref('google_ad_groups', true), url: { type: Sequelize.TEXT, allowNull: false }, url_hash: { type: Sequelize.CHAR(40), allowNull: false }, window_days: { type: Sequelize.INTEGER, allowNull: false }, ...metrics, ...stamps,
    });
    await queryInterface.addIndex('google_landing_page_performance', ['ad_account_id', 'google_ad_group_ref', 'url_hash', 'window_days'], { unique: true, name: 'uq_google_landing_page_performance' });

    // What the intelligence PROPOSES, and what a person decided. Nothing here changes a live campaign until an owner approves it.
    await queryInterface.createTable('google_search_term_proposals', {
      ...base, google_campaign_ref: ref('google_campaigns', true), google_ad_group_ref: ref('google_ad_groups'), type: { type: Sequelize.STRING(20), allowNull: false }, dedupe_key: { type: Sequelize.CHAR(40), allowNull: false },
      payload: { type: Sequelize.JSON, allowNull: false }, evidence: { type: Sequelize.JSON, allowNull: true }, status: { type: Sequelize.STRING(16), allowNull: false, defaultValue: 'proposed' },
      applied_resource: { type: Sequelize.STRING(255), allowNull: true }, error: { type: Sequelize.TEXT, allowNull: true }, decided_by_user_id: { type: Sequelize.INTEGER, allowNull: true }, decided_at: { type: Sequelize.DATE, allowNull: true },
      created_at: stamps.created_at, updated_at: stamps.updated_at,
    });
    await queryInterface.addIndex('google_search_term_proposals', ['google_ad_group_ref', 'type', 'dedupe_key'], { unique: true, name: 'uq_google_search_term_proposals' });
    await queryInterface.addIndex('google_search_term_proposals', ['organization_id', 'status'], { name: 'ix_google_search_term_proposals_status' });
  },
  down: async (queryInterface) => {
    for (const t of ['google_search_term_proposals', 'google_landing_page_performance', 'google_search_terms', 'google_asset_performance', 'google_ad_performance']) await queryInterface.dropTable(t);
  },
};
