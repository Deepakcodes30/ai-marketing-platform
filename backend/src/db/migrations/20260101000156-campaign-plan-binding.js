'use strict';

// Phase 5. A campaign draft records which saved plan it was built from and whether that plan was still true when it was used (plan_freshness), what it kept from
// the plan and where it differed (plan_adherence), and the optional AI review of the whole campaign (ai_review).
const TABLES = ['campaign_drafts', 'google_campaign_drafts'];
const COLUMNS = ['plan_freshness', 'plan_adherence', 'ai_review'];
// The goal the person wrote for this campaign, kept on the draft so the review can compare the campaign with it.
const TEXT_COLUMNS = ['goal_description'];

module.exports = {
  up: async (queryInterface, Sequelize) => {
    for (const table of TABLES) for (const column of COLUMNS) await queryInterface.addColumn(table, column, { type: Sequelize.JSON, allowNull: true });
    for (const table of TABLES) for (const column of TEXT_COLUMNS) await queryInterface.addColumn(table, column, { type: Sequelize.TEXT, allowNull: true });
  },
  down: async (queryInterface) => {
    for (const table of TABLES) for (const column of [...COLUMNS, ...TEXT_COLUMNS]) await queryInterface.removeColumn(table, column);
  },
};
