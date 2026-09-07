'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('videos', 'generation_method', {
      type: Sequelize.ENUM('slideshow', 'ai_reel'),
      allowNull: false,
      defaultValue: 'slideshow',
    });
    await queryInterface.addColumn('videos', 'video_style', {
      type: Sequelize.ENUM('ugc', 'cinematic', 'voiceover'),
      allowNull: true,
    });
    await queryInterface.addColumn('videos', 'product_id', {
      type: Sequelize.INTEGER,
      allowNull: true,
      references: { model: 'products', key: 'id' },
      onDelete: 'SET NULL',
    });

    await queryInterface.addColumn('content_batch_items', 'video_id', {
      type: Sequelize.INTEGER,
      allowNull: true,
      references: { model: 'videos', key: 'id' },
      onDelete: 'SET NULL',
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('content_batch_items', 'video_id');
    await queryInterface.removeColumn('videos', 'product_id');
    await queryInterface.removeColumn('videos', 'video_style');
    await queryInterface.removeColumn('videos', 'generation_method');
  },
};
