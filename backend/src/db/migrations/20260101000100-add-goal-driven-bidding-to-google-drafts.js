'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    // What the business is trying to achieve (TRAFFIC | LEADS | SALES | REVENUE | PROFIT) - the question that
    // used to go unasked. Nullable: drafts created before goal-driven bidding simply don't have one.
    await queryInterface.addColumn('google_campaign_drafts', 'business_goal', { type: Sequelize.STRING(20), allowNull: true });
    // The reviewed decision: {goal, strategy, target, degraded, overridden, rationale[], warnings[], signals{}}.
    // Approval sends exactly this (after re-checking its hard prerequisites), so what was reviewed is what runs.
    await queryInterface.addColumn('google_campaign_drafts', 'bidding', { type: Sequelize.JSON, allowNull: true });
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('google_campaign_drafts', 'bidding');
    await queryInterface.removeColumn('google_campaign_drafts', 'business_goal');
  },
};
