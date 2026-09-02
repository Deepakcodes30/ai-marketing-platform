'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('campaign_plans', {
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
        references: { model: 'meta_ad_accounts', key: 'id' },
        onDelete: 'SET NULL',
      },
      created_by_user_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onDelete: 'CASCADE',
      },
      goal_description: { type: Sequelize.TEXT, allowNull: false },
      budget_amount: { type: Sequelize.DECIMAL(12, 2), allowNull: false },
      budget_currency: { type: Sequelize.STRING, allowNull: false },
      recommended_objective: {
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
      campaign_structure: { type: Sequelize.TEXT, allowNull: true },
      budget_allocation: { type: Sequelize.TEXT, allowNull: true },
      audience_recommendations: { type: Sequelize.JSON, allowNull: true },
      placements: { type: Sequelize.TEXT, allowNull: true },
      creative_strategy: { type: Sequelize.TEXT, allowNull: true },
      testing_strategy: { type: Sequelize.TEXT, allowNull: true },
      reasoning: { type: Sequelize.TEXT, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });

    const now = new Date();
    await queryInterface.bulkInsert('features', [
      { key: 'ai_campaign_planner', name: 'AI Campaign Planner', category: 'Meta Ads', description: null, created_at: now, updated_at: now },
    ]);
  },

  down: async (queryInterface) => {
    await queryInterface.bulkDelete('features', { key: 'ai_campaign_planner' });
    await queryInterface.dropTable('campaign_plans');
  },
};
