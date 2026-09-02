'use strict';

module.exports = {
  up: async (queryInterface) => {
    const now = new Date();
    await queryInterface.bulkInsert('features', [
      { key: 'meta_ads', name: 'Meta Ads', category: 'Meta Ads', description: null, created_at: now, updated_at: now },
    ]);
  },

  down: async (queryInterface) => {
    await queryInterface.bulkDelete('features', { key: 'meta_ads' });
  },
};
