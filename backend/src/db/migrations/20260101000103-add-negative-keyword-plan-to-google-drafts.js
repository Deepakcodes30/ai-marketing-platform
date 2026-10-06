'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    // The negative keyword engine's judgement of a Search draft: {applied[], suggested[], rejected[], searchTermsAnalyzed, windowDays,
    // evaluatedAt}. `applied` is what is created on Google (with match types); `suggested` waits for a person; `rejected` carries every
    // reason it was not added. Null for drafts from before the engine - they are re-judged when approved.
    await queryInterface.addColumn('google_campaign_drafts', 'negative_keyword_plan', { type: Sequelize.JSON, allowNull: true });
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('google_campaign_drafts', 'negative_keyword_plan');
  },
};
