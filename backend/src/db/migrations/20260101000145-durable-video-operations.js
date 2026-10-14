'use strict';

// Long-running provider jobs (AI reels) need a durable record that outlives the HTTP request: which provider job it is, which credit hold pays for it, and who is
// recovering it. Nothing here changes a balance. Existing rows keep NULLs and behave as before.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('videos', 'provider_request_id', { type: Sequelize.STRING(120), allowNull: true });
    await queryInterface.addColumn('videos', 'credit_hold_id', { type: Sequelize.BIGINT, allowNull: true });
    await queryInterface.addColumn('videos', 'recovery_claimed_at', { type: Sequelize.DATE, allowNull: true });
    await queryInterface.addIndex('videos', ['status', 'generation_method', 'created_at'], { name: 'ix_videos_recover' });
    await queryInterface.addColumn('credit_holds', 'operation_ref', { type: Sequelize.STRING(80), allowNull: true });
    await queryInterface.addIndex('credit_holds', ['status', 'operation_ref'], { name: 'ix_holds_operation' });
  },
  down: async (queryInterface) => {
    await queryInterface.removeIndex('credit_holds', 'ix_holds_operation');
    await queryInterface.removeColumn('credit_holds', 'operation_ref');
    await queryInterface.removeIndex('videos', 'ix_videos_recover');
    await queryInterface.removeColumn('videos', 'recovery_claimed_at');
    await queryInterface.removeColumn('videos', 'credit_hold_id');
    await queryInterface.removeColumn('videos', 'provider_request_id');
  },
};
