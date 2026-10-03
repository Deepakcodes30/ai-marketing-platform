'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    // Reels and Stories are PLACEMENTS on Meta, not creative formats - a
    // property of the ad set, layered on top of a vertical video or image
    // creative. Validated against a fixed list at the application level.
    await queryInterface.addColumn('campaign_draft_ad_sets', 'placement', {
      type: Sequelize.STRING(20),
      allowNull: false,
      defaultValue: 'AUTOMATIC',
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('campaign_draft_ad_sets', 'placement');
  },
};
