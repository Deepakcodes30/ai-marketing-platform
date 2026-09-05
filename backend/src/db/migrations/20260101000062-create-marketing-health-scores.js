'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('marketing_health_scores', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      overall_score: { type: Sequelize.INTEGER, allowNull: false },
      content_score: { type: Sequelize.INTEGER, allowNull: true },
      ads_score: { type: Sequelize.INTEGER, allowNull: true },
      conversion_score: { type: Sequelize.INTEGER, allowNull: true },
      retention_score: { type: Sequelize.INTEGER, allowNull: true },
      brand_score: { type: Sequelize.INTEGER, allowNull: true },
      customer_acquisition_score: { type: Sequelize.INTEGER, allowNull: true },
      supporting_data: { type: Sequelize.JSON, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });

    const now = new Date();
    await queryInterface.bulkInsert('features', [
      { key: 'marketing_health_score', name: 'AI Marketing Health Score', category: 'Analytics', description: null, created_at: now, updated_at: now },
    ]);
  },

  down: async (queryInterface) => {
    await queryInterface.bulkDelete('features', { key: 'marketing_health_score' });
    await queryInterface.dropTable('marketing_health_scores');
  },
};
