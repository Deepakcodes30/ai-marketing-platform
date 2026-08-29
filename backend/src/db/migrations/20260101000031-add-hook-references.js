'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    for (const table of ['captions', 'scripts', 'ad_copies']) {
      await queryInterface.addColumn(table, 'hook_id', {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'hooks', key: 'id' },
        onDelete: 'SET NULL',
      });
    }
  },

  down: async (queryInterface) => {
    for (const table of ['captions', 'scripts', 'ad_copies']) {
      await queryInterface.removeColumn(table, 'hook_id');
    }
  },
};
