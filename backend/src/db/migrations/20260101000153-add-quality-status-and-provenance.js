'use strict';

// Every piece of generated copy now says whether it was quality-checked, and what it was built from.
//   quality_status: passed | needs_review | unjudged | failed. NULL means the text was written by a person, not generated, so it has no status.
//   quality_evaluation_id: the stored score sheet, when a judge actually scored it.
//   generation_provenance: the selected product / persona / pillar, the context version, the rubric and judge model, and what the judge found.
// quality_evaluations also records which rubric version and which model produced a score.
// Nothing is backfilled: posts made before this migration keep a NULL status and behave exactly as before.
const STATUS = ['passed', 'needs_review', 'unjudged', 'failed'];

module.exports = {
  up: async (queryInterface, Sequelize) => {
    for (const table of ['captions', 'social_posts']) {
      await queryInterface.addColumn(table, 'quality_status', { type: Sequelize.ENUM(...STATUS), allowNull: true });
      await queryInterface.addColumn(table, 'quality_evaluation_id', { type: Sequelize.INTEGER, allowNull: true });
      await queryInterface.addColumn(table, 'generation_provenance', { type: Sequelize.JSON, allowNull: true });
    }
    await queryInterface.addColumn('quality_evaluations', 'rubric_version', { type: Sequelize.STRING(40), allowNull: true });
    await queryInterface.addColumn('quality_evaluations', 'judge_model', { type: Sequelize.STRING(100), allowNull: true });
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('quality_evaluations', 'judge_model');
    await queryInterface.removeColumn('quality_evaluations', 'rubric_version');
    for (const table of ['social_posts', 'captions']) {
      await queryInterface.removeColumn(table, 'generation_provenance');
      await queryInterface.removeColumn(table, 'quality_evaluation_id');
      await queryInterface.removeColumn(table, 'quality_status');
    }
  },
};
