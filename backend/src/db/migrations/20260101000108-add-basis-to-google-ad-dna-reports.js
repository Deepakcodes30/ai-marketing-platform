'use strict';

// Which kind of numbers an Ad DNA report was computed from. NULL = a report made before per-ad reporting existed: it was built on CAMPAIGN-level numbers that every ad in a
// campaign inherited, so its "winning pattern" is not trustworthy and must not steer new ads. 'per_ad' = built from each ad's own performance.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('google_ad_dna_reports', 'basis', { type: Sequelize.STRING(16), allowNull: true });
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('google_ad_dna_reports', 'basis');
  },
};
