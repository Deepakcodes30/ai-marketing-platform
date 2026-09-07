'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('google_ad_analyses', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      google_ad_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'google_ads', key: 'id' },
        onDelete: 'CASCADE',
      },
      headline_theme: { type: Sequelize.STRING, allowNull: true },
      description_angle: { type: Sequelize.STRING, allowNull: true },
      has_numbers: { type: Sequelize.BOOLEAN, allowNull: true },
      has_price: { type: Sequelize.BOOLEAN, allowNull: true },
      length_category: { type: Sequelize.STRING, allowNull: true },
      analyzed_at: { type: Sequelize.DATE, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addConstraint('google_ad_analyses', {
      fields: ['google_ad_id'],
      type: 'unique',
      name: 'unique_analysis_per_google_ad',
    });

    await queryInterface.createTable('google_ad_dna_reports', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      winning_headline_theme: { type: Sequelize.STRING, allowNull: true },
      winning_description_angle: { type: Sequelize.STRING, allowNull: true },
      winning_has_numbers: { type: Sequelize.BOOLEAN, allowNull: true },
      winning_has_price: { type: Sequelize.BOOLEAN, allowNull: true },
      winning_length_category: { type: Sequelize.STRING, allowNull: true },
      narrative: { type: Sequelize.TEXT, allowNull: true },
      supporting_stats: { type: Sequelize.JSON, allowNull: true },
      ads_analyzed_count: { type: Sequelize.INTEGER, allowNull: false },
      created_by_user_id: { type: Sequelize.INTEGER, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });

    const now = new Date();
    await queryInterface.bulkInsert('features', [
      { key: 'google_creative_intelligence', name: 'Google Ad Copy Intelligence', category: 'Google Ads', description: null, created_at: now, updated_at: now },
    ]);
  },

  down: async (queryInterface) => {
    await queryInterface.bulkDelete('features', { key: 'google_creative_intelligence' });
    await queryInterface.dropTable('google_ad_dna_reports');
    await queryInterface.dropTable('google_ad_analyses');
  },
};
