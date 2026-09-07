'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('google_campaign_plans', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      ad_account_id: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'google_ad_accounts', key: 'id' },
        onDelete: 'SET NULL',
      },
      created_by_user_id: { type: Sequelize.INTEGER, allowNull: false },
      goal_description: { type: Sequelize.TEXT, allowNull: false },
      budget_amount: { type: Sequelize.DECIMAL(12, 2), allowNull: false },
      budget_currency: { type: Sequelize.STRING, allowNull: false },
      recommended_channel_type: { type: Sequelize.ENUM('SEARCH', 'PERFORMANCE_MAX'), allowNull: false },
      ad_group_structure: { type: Sequelize.TEXT, allowNull: true },
      budget_allocation: { type: Sequelize.TEXT, allowNull: true },
      keyword_recommendations: { type: Sequelize.JSON, allowNull: true },
      ad_copy_strategy: { type: Sequelize.TEXT, allowNull: true },
      testing_strategy: { type: Sequelize.TEXT, allowNull: true },
      reasoning: { type: Sequelize.TEXT, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.createTable('google_campaign_drafts', {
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
      google_campaign_plan_id: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'google_campaign_plans', key: 'id' },
        onDelete: 'SET NULL',
      },
      created_by_user_id: { type: Sequelize.INTEGER, allowNull: false },
      name: { type: Sequelize.STRING, allowNull: false },
      advertising_channel_type: { type: Sequelize.ENUM('SEARCH', 'PERFORMANCE_MAX'), allowNull: false },
      daily_budget: { type: Sequelize.DECIMAL(12, 2), allowNull: false },
      currency: { type: Sequelize.STRING, allowNull: false },
      status: { type: Sequelize.ENUM('draft', 'approved', 'failed'), allowNull: false, defaultValue: 'draft' },
      approved_by_user_id: { type: Sequelize.INTEGER, allowNull: true },
      approved_at: { type: Sequelize.DATE, allowNull: true },
      google_campaign_id: { type: Sequelize.STRING, allowNull: true },
      google_budget_id: { type: Sequelize.STRING, allowNull: true },
      error_message: { type: Sequelize.TEXT, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.createTable('google_campaign_draft_ad_groups', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      campaign_draft_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'google_campaign_drafts', key: 'id' },
        onDelete: 'CASCADE',
      },
      name: { type: Sequelize.STRING, allowNull: false },
      keywords: { type: Sequelize.JSON, allowNull: true },
      google_ad_group_id: { type: Sequelize.STRING, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.createTable('google_campaign_draft_ads', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      campaign_draft_ad_group_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'google_campaign_draft_ad_groups', key: 'id' },
        onDelete: 'CASCADE',
      },
      headlines: { type: Sequelize.JSON, allowNull: false },
      descriptions: { type: Sequelize.JSON, allowNull: false },
      final_url: { type: Sequelize.TEXT, allowNull: false },
      google_ad_id: { type: Sequelize.STRING, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });

    const now = new Date();
    await queryInterface.bulkInsert('features', [
      { key: 'google_campaign_planner', name: 'AI Google Campaign Planner', category: 'Google Ads', description: null, created_at: now, updated_at: now },
      { key: 'google_campaign_builder', name: 'AI Google Campaign Builder', category: 'Google Ads', description: null, created_at: now, updated_at: now },
    ]);
  },

  down: async (queryInterface) => {
    await queryInterface.bulkDelete('features', { key: ['google_campaign_planner', 'google_campaign_builder'] });
    await queryInterface.dropTable('google_campaign_draft_ads');
    await queryInterface.dropTable('google_campaign_draft_ad_groups');
    await queryInterface.dropTable('google_campaign_drafts');
    await queryInterface.dropTable('google_campaign_plans');
  },
};
