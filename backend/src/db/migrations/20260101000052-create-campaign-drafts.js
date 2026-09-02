'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('campaign_drafts', {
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
      campaign_plan_id: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'campaign_plans', key: 'id' },
        onDelete: 'SET NULL',
      },
      created_by_user_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onDelete: 'CASCADE',
      },
      name: { type: Sequelize.STRING, allowNull: false },
      objective: {
        type: Sequelize.ENUM(
          'OUTCOME_AWARENESS',
          'OUTCOME_TRAFFIC',
          'OUTCOME_ENGAGEMENT',
          'OUTCOME_LEADS',
          'OUTCOME_APP_PROMOTION',
          'OUTCOME_SALES'
        ),
        allowNull: false,
      },
      currency: { type: Sequelize.STRING, allowNull: false },
      status: {
        type: Sequelize.ENUM('draft', 'approved', 'created', 'rejected', 'failed'),
        allowNull: false,
        defaultValue: 'draft',
      },
      approved_by_user_id: { type: Sequelize.INTEGER, allowNull: true },
      approved_at: { type: Sequelize.DATE, allowNull: true },
      meta_campaign_id: { type: Sequelize.STRING, allowNull: true },
      error_message: { type: Sequelize.TEXT, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.createTable('campaign_draft_ad_sets', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      campaign_draft_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'campaign_drafts', key: 'id' },
        onDelete: 'CASCADE',
      },
      name: { type: Sequelize.STRING, allowNull: false },
      daily_budget: { type: Sequelize.DECIMAL(12, 2), allowNull: false },
      targeting: { type: Sequelize.JSON, allowNull: false },
      optimization_goal: { type: Sequelize.STRING, allowNull: false },
      billing_event: { type: Sequelize.STRING, allowNull: false },
      meta_ad_set_id: { type: Sequelize.STRING, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.createTable('campaign_draft_ads', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      campaign_draft_ad_set_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'campaign_draft_ad_sets', key: 'id' },
        onDelete: 'CASCADE',
      },
      name: { type: Sequelize.STRING, allowNull: false },
      headline: { type: Sequelize.STRING, allowNull: true },
      primary_text: { type: Sequelize.TEXT, allowNull: true },
      description: { type: Sequelize.TEXT, allowNull: true },
      cta_type: { type: Sequelize.STRING, allowNull: true },
      creative_source_type: { type: Sequelize.ENUM('creative', 'carousel', 'video'), allowNull: true },
      creative_source_id: { type: Sequelize.INTEGER, allowNull: true },
      meta_creative_id: { type: Sequelize.STRING, allowNull: true },
      meta_ad_id: { type: Sequelize.STRING, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });

    const now = new Date();
    await queryInterface.bulkInsert('features', [
      { key: 'ai_campaign_builder', name: 'AI Campaign Builder', category: 'Meta Ads', description: null, created_at: now, updated_at: now },
    ]);
  },

  down: async (queryInterface) => {
    await queryInterface.bulkDelete('features', { key: 'ai_campaign_builder' });
    await queryInterface.dropTable('campaign_draft_ads');
    await queryInterface.dropTable('campaign_draft_ad_sets');
    await queryInterface.dropTable('campaign_drafts');
  },
};
