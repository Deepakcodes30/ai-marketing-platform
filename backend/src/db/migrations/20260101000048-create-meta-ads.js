'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('meta_ad_accounts', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      meta_ad_account_id: { type: Sequelize.STRING, allowNull: false }, // e.g. "act_123456789"
      name: { type: Sequelize.STRING, allowNull: true },
      currency: { type: Sequelize.STRING, allowNull: true },
      timezone_name: { type: Sequelize.STRING, allowNull: true },
      account_status: { type: Sequelize.STRING, allowNull: true },
      access_token: { type: Sequelize.TEXT, allowNull: false }, // encrypted
      connected_by_user_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onDelete: 'CASCADE',
      },
      status: {
        type: Sequelize.ENUM('connected', 'revoked'),
        allowNull: false,
        defaultValue: 'connected',
      },
      last_synced_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addConstraint('meta_ad_accounts', {
      fields: ['organization_id', 'meta_ad_account_id'],
      type: 'unique',
      name: 'unique_ad_account_per_org',
    });

    await queryInterface.createTable('meta_campaigns', {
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
        references: { model: 'meta_ad_accounts', key: 'id' },
        onDelete: 'CASCADE',
      },
      meta_campaign_id: { type: Sequelize.STRING, allowNull: false },
      name: { type: Sequelize.STRING, allowNull: true },
      objective: { type: Sequelize.STRING, allowNull: true },
      status: { type: Sequelize.STRING, allowNull: true },
      daily_budget: { type: Sequelize.DECIMAL(12, 2), allowNull: true },
      lifetime_budget: { type: Sequelize.DECIMAL(12, 2), allowNull: true },
      start_time: { type: Sequelize.DATE, allowNull: true },
      stop_time: { type: Sequelize.DATE, allowNull: true },
      last_synced_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addConstraint('meta_campaigns', {
      fields: ['ad_account_id', 'meta_campaign_id'],
      type: 'unique',
      name: 'unique_campaign_per_account',
    });

    await queryInterface.createTable('meta_ad_sets', {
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
        references: { model: 'meta_campaigns', key: 'id' },
        onDelete: 'CASCADE',
      },
      meta_ad_set_id: { type: Sequelize.STRING, allowNull: false },
      name: { type: Sequelize.STRING, allowNull: true },
      status: { type: Sequelize.STRING, allowNull: true },
      daily_budget: { type: Sequelize.DECIMAL(12, 2), allowNull: true },
      optimization_goal: { type: Sequelize.STRING, allowNull: true },
      billing_event: { type: Sequelize.STRING, allowNull: true },
      targeting: { type: Sequelize.JSON, allowNull: true },
      last_synced_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addConstraint('meta_ad_sets', {
      fields: ['campaign_id', 'meta_ad_set_id'],
      type: 'unique',
      name: 'unique_adset_per_campaign',
    });

    await queryInterface.createTable('meta_ad_creatives', {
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
        references: { model: 'meta_ad_accounts', key: 'id' },
        onDelete: 'CASCADE',
      },
      meta_creative_id: { type: Sequelize.STRING, allowNull: false },
      name: { type: Sequelize.STRING, allowNull: true },
      image_url: { type: Sequelize.TEXT, allowNull: true },
      body: { type: Sequelize.TEXT, allowNull: true },
      title: { type: Sequelize.STRING, allowNull: true },
      object_story_spec: { type: Sequelize.JSON, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addConstraint('meta_ad_creatives', {
      fields: ['ad_account_id', 'meta_creative_id'],
      type: 'unique',
      name: 'unique_creative_per_account',
    });

    await queryInterface.createTable('meta_ads', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      ad_set_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'meta_ad_sets', key: 'id' },
        onDelete: 'CASCADE',
      },
      meta_ad_id: { type: Sequelize.STRING, allowNull: false },
      name: { type: Sequelize.STRING, allowNull: true },
      status: { type: Sequelize.STRING, allowNull: true },
      creative_id: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'meta_ad_creatives', key: 'id' },
        onDelete: 'SET NULL',
      },
      last_synced_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addConstraint('meta_ads', {
      fields: ['ad_set_id', 'meta_ad_id'],
      type: 'unique',
      name: 'unique_ad_per_adset',
    });

    await queryInterface.createTable('meta_audiences', {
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
        references: { model: 'meta_ad_accounts', key: 'id' },
        onDelete: 'CASCADE',
      },
      meta_audience_id: { type: Sequelize.STRING, allowNull: false },
      name: { type: Sequelize.STRING, allowNull: true },
      subtype: { type: Sequelize.STRING, allowNull: true },
      approximate_count: { type: Sequelize.INTEGER, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addConstraint('meta_audiences', {
      fields: ['ad_account_id', 'meta_audience_id'],
      type: 'unique',
      name: 'unique_audience_per_account',
    });

    await queryInterface.createTable('meta_campaign_insights', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      campaign_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'meta_campaigns', key: 'id' },
        onDelete: 'CASCADE',
      },
      spend: { type: Sequelize.DECIMAL(12, 2), allowNull: true },
      impressions: { type: Sequelize.BIGINT, allowNull: true },
      clicks: { type: Sequelize.BIGINT, allowNull: true },
      ctr: { type: Sequelize.DECIMAL(8, 4), allowNull: true },
      cpc: { type: Sequelize.DECIMAL(10, 4), allowNull: true },
      cpm: { type: Sequelize.DECIMAL(10, 4), allowNull: true },
      reach: { type: Sequelize.BIGINT, allowNull: true },
      frequency: { type: Sequelize.DECIMAL(6, 3), allowNull: true },
      actions: { type: Sequelize.JSON, allowNull: true },
      date_start: { type: Sequelize.DATEONLY, allowNull: true },
      date_stop: { type: Sequelize.DATEONLY, allowNull: true },
      synced_at: { type: Sequelize.DATE, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('meta_campaign_insights');
    await queryInterface.dropTable('meta_audiences');
    await queryInterface.dropTable('meta_ads');
    await queryInterface.dropTable('meta_ad_creatives');
    await queryInterface.dropTable('meta_ad_sets');
    await queryInterface.dropTable('meta_campaigns');
    await queryInterface.dropTable('meta_ad_accounts');
  },
};
