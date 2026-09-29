'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('rate_limits', {
      // "<limiter>:<client identity>", e.g. "ai:user:42" - the limiter
      // prefix keeps different limiters (different windows and ceilings)
      // from ever sharing a counter.
      key: { type: Sequelize.STRING(255), primaryKey: true, allowNull: false },
      hits: { type: Sequelize.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
      // Compared against the DATABASE's clock, never the app server's, so
      // several app instances with slightly different clocks still agree.
      reset_at: { type: Sequelize.DATE(3), allowNull: false },
    });
    // For the periodic sweep of expired windows.
    await queryInterface.addIndex('rate_limits', ['reset_at']);
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('rate_limits');
  },
};
