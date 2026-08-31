'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('inbox_items', 'suggested_reply', {
      type: Sequelize.TEXT,
      allowNull: true,
    });
    await queryInterface.addColumn('inbox_items', 'severity', {
      type: Sequelize.ENUM('low', 'medium', 'high'),
      allowNull: true,
    });
    await queryInterface.addColumn('inbox_items', 'escalated', {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('inbox_items', 'suggested_reply');
    await queryInterface.removeColumn('inbox_items', 'severity');
    await queryInterface.removeColumn('inbox_items', 'escalated');
  },
};
