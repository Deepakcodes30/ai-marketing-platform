'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('campaign_anomalies', 'recommendation_text', {
      type: Sequelize.TEXT,
      allowNull: true,
    });
    await queryInterface.addColumn('campaign_anomalies', 'recommended_action', {
      type: Sequelize.ENUM(
        'replace_creative',
        'pause_ad',
        'increase_budget',
        'decrease_budget',
        'shift_budget',
        'refresh_creative',
        'investigate_tracking',
        'no_action_needed'
      ),
      allowNull: true,
    });
    await queryInterface.addColumn('campaign_anomalies', 'target_ad_id', {
      type: Sequelize.INTEGER,
      allowNull: true,
      references: { model: 'meta_ads', key: 'id' },
      onDelete: 'SET NULL',
    });
    await queryInterface.addColumn('campaign_anomalies', 'recommendation_generated_at', {
      type: Sequelize.DATE,
      allowNull: true,
    });

    const now = new Date();
    await queryInterface.bulkInsert('features', [
      { key: 'ai_recommendations', name: 'AI Recommendations', category: 'Meta Ads', description: null, created_at: now, updated_at: now },
    ]);
  },

  down: async (queryInterface) => {
    await queryInterface.bulkDelete('features', { key: 'ai_recommendations' });
    await queryInterface.removeColumn('campaign_anomalies', 'recommendation_generated_at');
    await queryInterface.removeColumn('campaign_anomalies', 'target_ad_id');
    await queryInterface.removeColumn('campaign_anomalies', 'recommended_action');
    await queryInterface.removeColumn('campaign_anomalies', 'recommendation_text');
  },
};
