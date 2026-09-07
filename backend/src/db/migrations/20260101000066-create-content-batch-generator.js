'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('content_batches', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      created_by_user_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onDelete: 'CASCADE',
      },
      requested_count: { type: Sequelize.INTEGER, allowNull: false },
      platforms: { type: Sequelize.JSON, allowNull: false },
      start_date: { type: Sequelize.DATEONLY, allowNull: false },
      status: { type: Sequelize.ENUM('generating', 'ready', 'failed'), allowNull: false, defaultValue: 'generating' },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.createTable('content_batch_items', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      batch_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'content_batches', key: 'id' },
        onDelete: 'CASCADE',
      },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      calendar_entry_id: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'calendar_entries', key: 'id' },
        onDelete: 'SET NULL',
      },
      hook_id: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'hooks', key: 'id' },
        onDelete: 'SET NULL',
      },
      creative_id: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'creatives', key: 'id' },
        onDelete: 'SET NULL',
      },
      audio_suggestion: { type: Sequelize.TEXT, allowNull: true },
      status: { type: Sequelize.ENUM('generating', 'ready', 'approved', 'scheduled', 'failed'), allowNull: false, defaultValue: 'generating' },
      error_message: { type: Sequelize.TEXT, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.addColumn('captions', 'content_batch_item_id', {
      type: Sequelize.INTEGER,
      allowNull: true,
      references: { model: 'content_batch_items', key: 'id' },
      onDelete: 'SET NULL',
    });

    const now = new Date();
    await queryInterface.bulkInsert('features', [
      { key: 'content_batch_generator', name: 'AI Content Batch Generator', category: 'Content', description: null, created_at: now, updated_at: now },
    ]);
  },

  down: async (queryInterface) => {
    await queryInterface.bulkDelete('features', { key: 'content_batch_generator' });
    await queryInterface.removeColumn('captions', 'content_batch_item_id');
    await queryInterface.dropTable('content_batch_items');
    await queryInterface.dropTable('content_batches');
  },
};
