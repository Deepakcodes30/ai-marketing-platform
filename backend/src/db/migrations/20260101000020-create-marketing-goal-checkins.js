'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('marketing_goal_checkins', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      goal_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'marketing_goals', key: 'id' },
        onDelete: 'CASCADE',
      },
      actual_value: { type: Sequelize.DECIMAL(14, 2), allowNull: false },
      note: { type: Sequelize.TEXT, allowNull: true },
      recorded_at: { type: Sequelize.DATEONLY, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('marketing_goal_checkins');
  },
};
