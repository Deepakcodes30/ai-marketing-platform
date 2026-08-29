'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('calendar_entries', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      scheduled_date: { type: Sequelize.DATEONLY, allowNull: false },
      pillar_name: { type: Sequelize.STRING, allowNull: true },
      platform: { type: Sequelize.STRING, allowNull: false },
      content_type: { type: Sequelize.STRING, allowNull: false },
      caption_idea: { type: Sequelize.TEXT, allowNull: true },
      hashtags: { type: Sequelize.JSON, allowNull: true },
      best_time: { type: Sequelize.STRING, allowNull: true },
      status: {
        type: Sequelize.ENUM('planned', 'published', 'skipped'),
        allowNull: false,
        defaultValue: 'planned',
      },
      source: {
        type: Sequelize.ENUM('manual', 'ai_generated'),
        allowNull: false,
        defaultValue: 'manual',
      },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.addIndex('calendar_entries', ['organization_id', 'scheduled_date']);
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('calendar_entries');
  },
};
