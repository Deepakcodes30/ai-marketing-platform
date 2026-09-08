'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('content_batch_items', 'carousel_id', {
      type: Sequelize.INTEGER,
      allowNull: true,
      references: { model: 'carousels', key: 'id' },
      onDelete: 'SET NULL',
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('content_batch_items', 'carousel_id');
  },
};
