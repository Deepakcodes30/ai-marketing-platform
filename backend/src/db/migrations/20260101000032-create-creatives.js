'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('creatives', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      creative_type: {
        type: Sequelize.ENUM(
          'image',
          'product_creative',
          'social_post',
          'carousel',
          'ad_creative',
          'thumbnail',
          'banner'
        ),
        allowNull: false,
      },
      prompt: { type: Sequelize.TEXT, allowNull: false },
      aspect_ratio: { type: Sequelize.STRING, allowNull: false },
      product_name: { type: Sequelize.STRING, allowNull: true },
      pillar_name: { type: Sequelize.STRING, allowNull: true },
      include_logo: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      image_url: { type: Sequelize.STRING, allowNull: true },
      status: {
        type: Sequelize.ENUM('pending', 'completed', 'failed'),
        allowNull: false,
        defaultValue: 'pending',
      },
      error_message: { type: Sequelize.TEXT, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('creatives');
  },
};
