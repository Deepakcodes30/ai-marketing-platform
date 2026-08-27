'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('personas', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      name: { type: Sequelize.STRING, allowNull: false },
      demographics: { type: Sequelize.JSON, allowNull: true },
      goals: { type: Sequelize.JSON, allowNull: true },
      pain_points: { type: Sequelize.JSON, allowNull: true },
      desires: { type: Sequelize.JSON, allowNull: true },
      objections: { type: Sequelize.JSON, allowNull: true },
      buying_triggers: { type: Sequelize.JSON, allowNull: true },
      buying_barriers: { type: Sequelize.JSON, allowNull: true },
      preferred_channels: { type: Sequelize.JSON, allowNull: true },
      content_preferences: { type: Sequelize.JSON, allowNull: true },
      source: {
        type: Sequelize.ENUM('manual', 'ai_generated'),
        allowNull: false,
        defaultValue: 'manual',
      },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('personas');
  },
};
