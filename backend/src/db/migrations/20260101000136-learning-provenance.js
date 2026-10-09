'use strict';

// Why this table exists: a campaign's "which learnings was it given" record used to be written after the draft was saved, and a failed write was only logged.
// The draft then looked as if it had been built without learnings, and could be counted that way when the loop is scored. This keeps ONE row per campaign
// draft with the exact selection (learning ids, modes, status at the time) as it was when the campaign was built, and whether it has been written out. If the
// write fails the selection is still here, so it can be retried without re-reading the ledger (which may have changed) and without touching the draft.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('learning_provenance', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: { type: Sequelize.INTEGER, allowNull: false },
      platform: { type: Sequelize.STRING(10), allowNull: false },
      target_type: { type: Sequelize.STRING(32), allowNull: false },
      target_id: { type: Sequelize.INTEGER, allowNull: false },
      // recorded = every selected learning is written to learning_applications | failed = write failed, retryable | unavailable = the ledger could not be read, so none were given
      status: { type: Sequelize.STRING(12), allowNull: false },
      selections: { type: Sequelize.JSON, allowNull: false }, // [{ learningId, mode, status }] exactly as given
      expected_count: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      recorded_count: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      attempts: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      last_error: { type: Sequelize.STRING(500), allowNull: true },
      last_attempt_at: { type: Sequelize.DATE, allowNull: true },
      recorded_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });
    await queryInterface.addIndex('learning_provenance', ['target_type', 'target_id'], { unique: true, name: 'uq_learning_provenance_target' });
    await queryInterface.addIndex('learning_provenance', ['organization_id', 'status'], { name: 'ix_learning_provenance_org_status' });
  },
  down: async (queryInterface) => {
    await queryInterface.dropTable('learning_provenance');
  },
};
