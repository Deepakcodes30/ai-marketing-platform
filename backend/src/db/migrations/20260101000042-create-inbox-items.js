'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('inbox_items', {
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
      type: { type: Sequelize.ENUM('comment', 'message', 'mention'), allowNull: false },
      platform: { type: Sequelize.ENUM('facebook', 'instagram'), allowNull: false },
      external_id: { type: Sequelize.STRING, allowNull: false },
      from_name: { type: Sequelize.STRING, allowNull: true },
      from_platform_id: { type: Sequelize.STRING, allowNull: true },
      content: { type: Sequelize.TEXT, allowNull: true },
      source_post_id: { type: Sequelize.STRING, allowNull: true },
      permalink: { type: Sequelize.TEXT, allowNull: true },
      classification: {
        type: Sequelize.ENUM('customer_question', 'complaint', 'lead', 'spam', 'praise', 'purchase_intent'),
        allowNull: true,
      },
      status: {
        type: Sequelize.ENUM('unread', 'read', 'replied', 'archived'),
        allowNull: false,
        defaultValue: 'unread',
      },
      received_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.addConstraint('inbox_items', {
      fields: ['social_account_id', 'type', 'external_id'],
      type: 'unique',
      name: 'unique_inbox_item_per_account',
    });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('inbox_items');
  },
};
