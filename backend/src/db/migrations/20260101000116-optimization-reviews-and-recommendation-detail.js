'use strict';

// Two trust features for the optimizer and the AI's recommendations (migration 116):
//   campaign_optimization_reviews: "no action" is a recorded outcome, not silence. Every reviewed campaign has its latest outcome (no_action, action_recommended or
//     insufficient_data), when that outcome began, and the checks behind it (CPA stable, no fatigue, ...), so a quiet campaign is visibly checked rather than ignored.
//   campaign_anomalies.recommendation_detail: each recommendation carries confidence, the evidence (real numbers), the risk and the reason.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('campaign_optimization_reviews', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE' },
      platform: { type: Sequelize.STRING(10), allowNull: false },
      campaign_key: { type: Sequelize.STRING(32), allowNull: false },
      campaign_id: { type: Sequelize.INTEGER, allowNull: true },
      google_campaign_id: { type: Sequelize.INTEGER, allowNull: true },
      outcome: { type: Sequelize.STRING(24), allowNull: false },
      outcome_since: { type: Sequelize.DATE, allowNull: false },
      reviewed_at: { type: Sequelize.DATE, allowNull: false },
      headline: { type: Sequelize.STRING(255), allowNull: false },
      reason: { type: Sequelize.TEXT, allowNull: true },
      checks: { type: Sequelize.JSON, allowNull: false },
      stats: { type: Sequelize.JSON, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('campaign_optimization_reviews', ['organization_id', 'campaign_key'], { unique: true, name: 'uq_optimization_review_campaign' });
    await queryInterface.addColumn('campaign_anomalies', 'recommendation_detail', { type: Sequelize.JSON, allowNull: true });
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('campaign_anomalies', 'recommendation_detail');
    await queryInterface.dropTable('campaign_optimization_reviews');
  },
};
