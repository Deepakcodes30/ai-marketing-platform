'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('competitor_reports', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      competitor_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'competitors', key: 'id' },
        onDelete: 'CASCADE',
      },
      analyzed_data: { type: Sequelize.JSON, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('competitor_reports');
  },
};
