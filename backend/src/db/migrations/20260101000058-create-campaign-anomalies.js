'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('campaign_anomalies', {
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
      type: {
        type: Sequelize.ENUM('cpa_spike', 'ctr_drop', 'creative_fatigue', 'budget_underspend', 'budget_capped', 'tracking_problem', 'conversion_drop'),
        allowNull: false,
      },
      severity: { type: Sequelize.ENUM('low', 'medium', 'high'), allowNull: false },
      explanation: { type: Sequelize.TEXT, allowNull: false },
      supporting_data: { type: Sequelize.JSON, allowNull: true },
      status: {
        type: Sequelize.ENUM('active', 'resolved', 'dismissed'),
        allowNull: false,
        defaultValue: 'active',
      },
      detected_at: { type: Sequelize.DATE, allowNull: false },
      resolved_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });

    const now = new Date();
    await queryInterface.bulkInsert('features', [
      { key: 'anomaly_detection', name: 'Anomaly Detection', category: 'Meta Ads', description: null, created_at: now, updated_at: now },
    ]);
  },

  down: async (queryInterface) => {
    await queryInterface.bulkDelete('features', { key: 'anomaly_detection' });
    await queryInterface.dropTable('campaign_anomalies');
  },
};
