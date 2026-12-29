'use strict';

// Additive only. Older creatives have no manifest: their saved references are read as product photos.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const cols = await queryInterface.describeTable('creatives');
    if (!cols.reference_manifest) await queryInterface.addColumn('creatives', 'reference_manifest', { type: Sequelize.JSON, allowNull: true });
    if (!cols.placement) await queryInterface.addColumn('creatives', 'placement', { type: Sequelize.STRING(30), allowNull: true });
  },
  down: async (queryInterface) => {
    const cols = await queryInterface.describeTable('creatives');
    if (cols.placement) await queryInterface.removeColumn('creatives', 'placement');
    if (cols.reference_manifest) await queryInterface.removeColumn('creatives', 'reference_manifest');
  },
};
