'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('creative_analyses', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      campaign_draft_ad_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'campaign_draft_ads', key: 'id' },
        onDelete: 'CASCADE',
        unique: true,
      },
      hook: { type: Sequelize.STRING, allowNull: true },
      format: { type: Sequelize.STRING, allowNull: true },
      visual: { type: Sequelize.TEXT, allowNull: true },
      product: { type: Sequelize.STRING, allowNull: true },
      audience: { type: Sequelize.STRING, allowNull: true },
      message: { type: Sequelize.STRING, allowNull: true },
      cta_category: { type: Sequelize.STRING, allowNull: true },
      length_category: { type: Sequelize.STRING, allowNull: true },
      emotion: { type: Sequelize.STRING, allowNull: true },
      funnel_stage: { type: Sequelize.STRING, allowNull: true },
      analyzed_at: { type: Sequelize.DATE, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });

    const now = new Date();
    await queryInterface.bulkInsert('features', [
      { key: 'creative_intelligence', name: 'Creative Intelligence Engine', category: 'Meta Ads', description: null, created_at: now, updated_at: now },
    ]);
  },

  down: async (queryInterface) => {
    await queryInterface.bulkDelete('features', { key: 'creative_intelligence' });
    await queryInterface.dropTable('creative_analyses');
  },
};
