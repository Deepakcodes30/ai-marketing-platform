'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('creative_dna_reports', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      winning_hook: { type: Sequelize.STRING, allowNull: true },
      winning_format: { type: Sequelize.STRING, allowNull: true },
      winning_audience: { type: Sequelize.STRING, allowNull: true },
      winning_cta_category: { type: Sequelize.STRING, allowNull: true },
      winning_length_category: { type: Sequelize.STRING, allowNull: true },
      winning_emotion: { type: Sequelize.STRING, allowNull: true },
      winning_funnel_stage: { type: Sequelize.STRING, allowNull: true },
      narrative: { type: Sequelize.TEXT, allowNull: true },
      supporting_stats: { type: Sequelize.JSON, allowNull: true },
      ads_analyzed_count: { type: Sequelize.INTEGER, allowNull: false },
      created_by_user_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onDelete: 'CASCADE',
      },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });

    const now = new Date();
    await queryInterface.bulkInsert('features', [
      { key: 'creative_dna', name: 'Creative DNA', category: 'Meta Ads', description: null, created_at: now, updated_at: now },
    ]);
  },

  down: async (queryInterface) => {
    await queryInterface.bulkDelete('features', { key: 'creative_dna' });
    await queryInterface.dropTable('creative_dna_reports');
  },
};
