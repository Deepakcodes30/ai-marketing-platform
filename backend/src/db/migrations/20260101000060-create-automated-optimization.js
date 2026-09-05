'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('optimization_settings', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      action_type: {
        type: Sequelize.ENUM('pause_ad', 'increase_budget', 'decrease_budget', 'shift_budget', 'refresh_creative', 'launch_replacement'),
        allowNull: false,
      },
      approval_level: {
        type: Sequelize.ENUM('manual', 'ai_recommends', 'ai_executes'),
        allowNull: false,
        defaultValue: 'manual',
      },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addConstraint('optimization_settings', {
      fields: ['organization_id', 'action_type'],
      type: 'unique',
      name: 'unique_setting_per_org_action',
    });

    await queryInterface.createTable('optimization_actions', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      anomaly_id: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'campaign_anomalies', key: 'id' },
        onDelete: 'SET NULL',
      },
      action_type: {
        type: Sequelize.ENUM('pause_ad', 'increase_budget', 'decrease_budget', 'shift_budget', 'refresh_creative', 'launch_replacement'),
        allowNull: false,
      },
      status: {
        type: Sequelize.ENUM('proposed', 'approved', 'executed', 'rejected', 'failed'),
        allowNull: false,
        defaultValue: 'proposed',
      },
      target_type: { type: Sequelize.ENUM('meta_ad', 'meta_ad_set'), allowNull: true },
      target_id: { type: Sequelize.INTEGER, allowNull: true },
      previous_value: { type: Sequelize.JSON, allowNull: true },
      new_value: { type: Sequelize.JSON, allowNull: true },
      description: { type: Sequelize.TEXT, allowNull: false },
      executed_autonomously: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      approved_by_user_id: { type: Sequelize.INTEGER, allowNull: true },
      error_message: { type: Sequelize.TEXT, allowNull: true },
      executed_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });

    const now = new Date();
    await queryInterface.bulkInsert('features', [
      { key: 'automated_optimization', name: 'Automated Optimization', category: 'Meta Ads', description: null, created_at: now, updated_at: now },
    ]);
  },

  down: async (queryInterface) => {
    await queryInterface.bulkDelete('features', { key: 'automated_optimization' });
    await queryInterface.dropTable('optimization_actions');
    await queryInterface.dropTable('optimization_settings');
  },
};
