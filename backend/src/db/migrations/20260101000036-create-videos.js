'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('videos', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      script_id: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'scripts', key: 'id' },
        onDelete: 'SET NULL',
      },
      topic: { type: Sequelize.STRING, allowNull: true },
      scenes: { type: Sequelize.JSON, allowNull: true },
      music_url: { type: Sequelize.STRING, allowNull: true },
      video_url: { type: Sequelize.STRING, allowNull: true },
      has_voiceover: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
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
    await queryInterface.dropTable('videos');
  },
};
