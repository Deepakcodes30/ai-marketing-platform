'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.removeColumn('social_posts', 'media_url');
    await queryInterface.addColumn('social_posts', 'media_urls', {
      type: Sequelize.JSON,
      allowNull: true,
    });
    await queryInterface.addColumn('social_posts', 'media_type', {
      type: Sequelize.ENUM('image', 'video'),
      allowNull: true,
    });
  },

  down: async (queryInterface, Sequelize) => {
    await queryInterface.removeColumn('social_posts', 'media_urls');
    await queryInterface.removeColumn('social_posts', 'media_type');
    await queryInterface.addColumn('social_posts', 'media_url', {
      type: Sequelize.TEXT,
      allowNull: true,
    });
  },
};
