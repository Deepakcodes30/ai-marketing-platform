'use strict';

// A request that is still running touches its hold every few minutes, so the cleanup job can tell "still working" from "the server died".
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('credit_holds', 'heartbeat_at', { type: Sequelize.DATE, allowNull: true });
  },
  down: async (queryInterface) => { await queryInterface.removeColumn('credit_holds', 'heartbeat_at'); },
};
