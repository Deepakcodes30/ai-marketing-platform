'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    // Variant Testing is folded into the existing 'ad_copy' feature rather
    // than being its own gated item - remove the seed row from the earlier
    // migration so the feature registry doesn't have an unused, misleading
    // entry that was never actually wired to anything. Any plan_features
    // link to it cascades away automatically via the existing FK constraint.
    await queryInterface.bulkDelete('features', { key: 'variant_testing' });

    await queryInterface.addColumn('ad_copies', 'batch_id', {
      type: Sequelize.STRING,
      allowNull: true,
    });
  },

  down: async (queryInterface, Sequelize) => {
    await queryInterface.removeColumn('ad_copies', 'batch_id');
    const now = new Date();
    await queryInterface.bulkInsert('features', [
      { key: 'variant_testing', name: 'Variant Testing', category: 'Copywriter', description: null, created_at: now, updated_at: now },
    ]);
  },
};
