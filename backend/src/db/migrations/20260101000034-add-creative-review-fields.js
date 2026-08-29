'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('creatives', 'base_image_url', {
      type: Sequelize.STRING,
      allowNull: true,
    });
    await queryInterface.addColumn('creatives', 'reviewed', {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    });
    await queryInterface.addColumn('creatives', 'revision_instruction', {
      type: Sequelize.TEXT,
      allowNull: true,
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('creatives', 'base_image_url');
    await queryInterface.removeColumn('creatives', 'reviewed');
    await queryInterface.removeColumn('creatives', 'revision_instruction');
  },
};
