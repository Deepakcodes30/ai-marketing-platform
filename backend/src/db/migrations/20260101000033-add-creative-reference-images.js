'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('creatives', 'reference_image_urls', {
      type: Sequelize.JSON,
      allowNull: true,
    });
    await queryInterface.addColumn('creatives', 'source_product_id', {
      type: Sequelize.INTEGER,
      allowNull: true,
      references: { model: 'products', key: 'id' },
      onDelete: 'SET NULL',
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('creatives', 'reference_image_urls');
    await queryInterface.removeColumn('creatives', 'source_product_id');
  },
};
