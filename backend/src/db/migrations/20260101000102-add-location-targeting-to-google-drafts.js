'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    // Where the campaign runs: {mode, countryCode, targets[], proximities[], exclusions[], presence, warnings[]}. Every place is
    // Google's own record (id, name, type) re-verified when saved. Null for drafts created before this, which keep using the
    // organization's country at approval.
    await queryInterface.addColumn('google_campaign_drafts', 'location_targeting', { type: Sequelize.JSON, allowNull: true });
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('google_campaign_drafts', 'location_targeting');
  },
};
