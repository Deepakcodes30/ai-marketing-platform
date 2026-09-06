'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('google_ad_accounts', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      google_customer_id: { type: Sequelize.STRING, allowNull: false },
      name: { type: Sequelize.STRING, allowNull: true },
      currency_code: { type: Sequelize.STRING, allowNull: true },
      time_zone: { type: Sequelize.STRING, allowNull: true },
      refresh_token: { type: Sequelize.TEXT, allowNull: false },
      connected_by_user_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onDelete: 'CASCADE',
      },
      status: { type: Sequelize.ENUM('connected', 'revoked'), allowNull: false, defaultValue: 'connected' },
      last_synced_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addConstraint('google_ad_accounts', {
      fields: ['organization_id', 'google_customer_id'],
      type: 'unique',
      name: 'unique_google_account_per_org',
    });

    await queryInterface.createTable('google_campaigns', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      ad_account_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'google_ad_accounts', key: 'id' },
        onDelete: 'CASCADE',
      },
      google_campaign_id: { type: Sequelize.STRING, allowNull: false },
      google_budget_id: { type: Sequelize.STRING, allowNull: true },
      name: { type: Sequelize.STRING, allowNull: true },
      advertising_channel_type: { type: Sequelize.STRING, allowNull: true },
      status: { type: Sequelize.STRING, allowNull: true },
      daily_budget: { type: Sequelize.DECIMAL(12, 2), allowNull: true },
      last_synced_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addConstraint('google_campaigns', {
      fields: ['ad_account_id', 'google_campaign_id'],
      type: 'unique',
      name: 'unique_google_campaign_per_account',
    });

    await queryInterface.createTable('google_ad_groups', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      campaign_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'google_campaigns', key: 'id' },
        onDelete: 'CASCADE',
      },
      google_ad_group_id: { type: Sequelize.STRING, allowNull: false },
      name: { type: Sequelize.STRING, allowNull: true },
      status: { type: Sequelize.STRING, allowNull: true },
      last_synced_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addConstraint('google_ad_groups', {
      fields: ['campaign_id', 'google_ad_group_id'],
      type: 'unique',
      name: 'unique_google_adgroup_per_campaign',
    });

    await queryInterface.createTable('google_ads', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      ad_group_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'google_ad_groups', key: 'id' },
        onDelete: 'CASCADE',
      },
      google_ad_id: { type: Sequelize.STRING, allowNull: false },
      name: { type: Sequelize.STRING, allowNull: true },
      status: { type: Sequelize.STRING, allowNull: true },
      headlines: { type: Sequelize.JSON, allowNull: true },
      descriptions: { type: Sequelize.JSON, allowNull: true },
      final_url: { type: Sequelize.TEXT, allowNull: true },
      last_synced_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addConstraint('google_ads', {
      fields: ['ad_group_id', 'google_ad_id'],
      type: 'unique',
      name: 'unique_google_ad_per_adgroup',
    });

    await queryInterface.createTable('google_ad_insights', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      campaign_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'google_campaigns', key: 'id' },
        onDelete: 'CASCADE',
      },
      spend: { type: Sequelize.DECIMAL(12, 2), allowNull: true },
      impressions: { type: Sequelize.BIGINT, allowNull: true },
      clicks: { type: Sequelize.BIGINT, allowNull: true },
      ctr: { type: Sequelize.DECIMAL(8, 4), allowNull: true },
      cpc: { type: Sequelize.DECIMAL(10, 4), allowNull: true },
      conversions: { type: Sequelize.INTEGER, allowNull: true },
      conversions_value: { type: Sequelize.DECIMAL(14, 2), allowNull: true },
      synced_at: { type: Sequelize.DATE, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });

    const now = new Date();
    await queryInterface.bulkInsert('features', [
      { key: 'google_ads', name: 'Google Ads', category: 'Google Ads', description: null, created_at: now, updated_at: now },
    ]);
  },

  down: async (queryInterface) => {
    await queryInterface.bulkDelete('features', { key: 'google_ads' });
    await queryInterface.dropTable('google_ad_insights');
    await queryInterface.dropTable('google_ads');
    await queryInterface.dropTable('google_ad_groups');
    await queryInterface.dropTable('google_campaigns');
    await queryInterface.dropTable('google_ad_accounts');
  },
};
