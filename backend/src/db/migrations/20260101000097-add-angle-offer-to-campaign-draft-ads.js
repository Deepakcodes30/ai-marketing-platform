'use strict';

// The strategy-declared tags that let Creative DNA learn which message
// angle and which offer type actually perform - set at generation time
// from controlled vocabularies, so they group cleanly (free text never
// would). Nullable: ads created before this, or by the manual test
// matrix, simply have no angle/offer tag.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('campaign_draft_ads', 'angle', { type: Sequelize.STRING(50), allowNull: true });
    await queryInterface.addColumn('campaign_draft_ads', 'offer', { type: Sequelize.STRING(50), allowNull: true });
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('campaign_draft_ads', 'angle');
    await queryInterface.removeColumn('campaign_draft_ads', 'offer');
  },
};
