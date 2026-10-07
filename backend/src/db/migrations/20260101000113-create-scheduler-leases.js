'use strict';

// One row per scheduled job. A lease says "this process is running this job right now"; it expires on its own if the process dies, so another instance takes over.
// `token` goes up on every takeover (a fencing token): a process that was paused and wakes up after losing its lease can tell, and stops before doing anything that matters.
// last_finished_at is what stops three instances each running a 30-minute job in turn, three times per 30 minutes.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('scheduler_leases', {
      name: { type: Sequelize.STRING(80), primaryKey: true, allowNull: false },
      holder: { type: Sequelize.STRING(120), allowNull: false },
      token: { type: Sequelize.BIGINT, allowNull: false, defaultValue: 1 },
      expires_at: { type: Sequelize.DATE(3), allowNull: false },
      last_started_at: { type: Sequelize.DATE(3), allowNull: true },
      last_finished_at: { type: Sequelize.DATE(3), allowNull: true },
      last_status: { type: Sequelize.STRING(16), allowNull: true }, // ok | failed
      last_error: { type: Sequelize.TEXT, allowNull: true },
      last_duration_ms: { type: Sequelize.INTEGER, allowNull: true },
      runs: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
  },
  down: async (queryInterface) => queryInterface.dropTable('scheduler_leases'),
};
