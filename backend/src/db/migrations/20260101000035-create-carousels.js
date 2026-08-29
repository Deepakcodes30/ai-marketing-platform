'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('carousels', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      topic: { type: Sequelize.STRING, allowNull: false },
      pillar_name: { type: Sequelize.STRING, allowNull: true },
      cover_headline: { type: Sequelize.STRING, allowNull: true },
      cover_subtext: { type: Sequelize.STRING, allowNull: true },
      cover_image_url: { type: Sequelize.STRING, allowNull: true },
      cta: { type: Sequelize.STRING, allowNull: true },
      slides: { type: Sequelize.JSON, allowNull: true },
      status: {
        type: Sequelize.ENUM('pending', 'completed', 'failed'),
        allowNull: false,
        defaultValue: 'pending',
      },
      error_message: { type: Sequelize.TEXT, allowNull: true },
      source: {
        type: Sequelize.ENUM('manual', 'ai_generated'),
        allowNull: false,
        defaultValue: 'ai_generated',
      },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('carousels');
  },
};
