'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('social_posts', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      social_account_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'social_accounts', key: 'id' },
        onDelete: 'CASCADE',
      },
      calendar_entry_id: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'calendar_entries', key: 'id' },
        onDelete: 'SET NULL',
      },
      platform: { type: Sequelize.ENUM('facebook', 'instagram'), allowNull: false },
      caption: { type: Sequelize.TEXT, allowNull: true },
      media_url: { type: Sequelize.TEXT, allowNull: true },
      status: {
        type: Sequelize.ENUM('draft', 'scheduled', 'published', 'failed'),
        allowNull: false,
        defaultValue: 'draft',
      },
      approval_status: {
        type: Sequelize.ENUM('pending', 'approved', 'rejected'),
        allowNull: false,
        defaultValue: 'pending',
      },
      scheduled_at: { type: Sequelize.DATE, allowNull: true },
      published_at: { type: Sequelize.DATE, allowNull: true },
      platform_post_id: { type: Sequelize.STRING, allowNull: true },
      error_message: { type: Sequelize.TEXT, allowNull: true },
      created_by_user_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onDelete: 'CASCADE',
      },
      source: {
        type: Sequelize.ENUM('manual', 'from_calendar'),
        allowNull: false,
        defaultValue: 'manual',
      },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('social_posts');
  },
};
