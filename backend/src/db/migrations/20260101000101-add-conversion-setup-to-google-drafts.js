'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    // The conversion setup the person confirmed: {goalType, actions:[{id,name,category,...}], warnings, status, customGoal,
    // configuredAt, error}. status goes pending -> configured | failed once the campaign exists. Null for Traffic drafts
    // (nothing to optimize toward) and for drafts created before conversion setup existed.
    await queryInterface.addColumn('google_campaign_drafts', 'conversion_setup', { type: Sequelize.JSON, allowNull: true });
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('google_campaign_drafts', 'conversion_setup');
  },
};
