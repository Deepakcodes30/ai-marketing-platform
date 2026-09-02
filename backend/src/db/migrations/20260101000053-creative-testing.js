'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('campaign_draft_ads', 'test_batch_id', {
      type: Sequelize.STRING,
      allowNull: true,
    });

    const now = new Date();
    await queryInterface.bulkInsert('features', [
      { key: 'ai_creative_testing', name: 'AI Creative Testing', category: 'Meta Ads', description: null, created_at: now, updated_at: now },
    ]);
  },

  down: async (queryInterface) => {
    await queryInterface.bulkDelete('features', { key: 'ai_creative_testing' });
    await queryInterface.removeColumn('campaign_draft_ads', 'test_batch_id');
  },
};
