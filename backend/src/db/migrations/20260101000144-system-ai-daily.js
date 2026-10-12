'use strict';

// One counter per business per day for the AI calls the system makes on its own, shared by every server instance (a counter in each process's memory multiplies the ceiling by the number of servers).
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('system_ai_daily', {
      organization_id: { type: Sequelize.INTEGER, allowNull: false, primaryKey: true },
      day: { type: Sequelize.DATEONLY, allowNull: false, primaryKey: true },
      calls: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
    });
  },
  down: async (queryInterface) => { await queryInterface.dropTable('system_ai_daily'); },
};
