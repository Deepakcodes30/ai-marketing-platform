'use strict';

// Experiments (migration 117): a controlled test is a first-class object - a hypothesis, two or more variants (the first is the control), the one metric that decides it, the
// evidence required before anyone may call a winner, and the recorded conclusion. Measurements are stored per variant over the experiment's own window, so the result is never
// confused with the 30-day snapshots the rest of the platform keeps.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('experiments', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE' },
      platform: { type: Sequelize.STRING(10), allowNull: false, defaultValue: 'meta' },
      name: { type: Sequelize.STRING(160), allowNull: false },
      hypothesis: { type: Sequelize.TEXT, allowNull: false },
      dimension: { type: Sequelize.STRING(48), allowNull: false },
      metric: { type: Sequelize.STRING(8), allowNull: false },
      status: { type: Sequelize.STRING(12), allowNull: false, defaultValue: 'draft' },
      min_days: { type: Sequelize.INTEGER, allowNull: false },
      max_days: { type: Sequelize.INTEGER, allowNull: false },
      min_impressions: { type: Sequelize.INTEGER, allowNull: false },
      min_events: { type: Sequelize.INTEGER, allowNull: false },
      campaign_id: { type: Sequelize.INTEGER, allowNull: true },
      started_at: { type: Sequelize.DATE, allowNull: true },
      ended_at: { type: Sequelize.DATE, allowNull: true },
      last_evaluated_at: { type: Sequelize.DATE, allowNull: true },
      outcome: { type: Sequelize.STRING(16), allowNull: true },
      winner_variant_id: { type: Sequelize.INTEGER, allowNull: true },
      conclusion: { type: Sequelize.JSON, allowNull: true },
      created_by_user_id: { type: Sequelize.INTEGER, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('experiments', ['organization_id', 'status'], { name: 'idx_experiments_org_status' });
    await queryInterface.addIndex('experiments', ['campaign_id', 'status'], { name: 'idx_experiments_campaign_status' });

    await queryInterface.createTable('experiment_variants', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      experiment_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'experiments', key: 'id' }, onDelete: 'CASCADE' },
      position: { type: Sequelize.INTEGER, allowNull: false },
      label: { type: Sequelize.STRING(120), allowNull: false },
      value: { type: Sequelize.STRING(120), allowNull: false },
      is_control: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      meta_ad_id: { type: Sequelize.INTEGER, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('experiment_variants', ['experiment_id', 'position'], { unique: true, name: 'uq_experiment_variant_position' });
    await queryInterface.addIndex('experiment_variants', ['meta_ad_id'], { name: 'idx_experiment_variants_ad' });

    await queryInterface.createTable('experiment_measurements', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      experiment_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'experiments', key: 'id' }, onDelete: 'CASCADE' },
      variant_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'experiment_variants', key: 'id' }, onDelete: 'CASCADE' },
      window_since: { type: Sequelize.DATEONLY, allowNull: false },
      window_until: { type: Sequelize.DATEONLY, allowNull: false },
      impressions: { type: Sequelize.BIGINT, allowNull: false, defaultValue: 0 },
      clicks: { type: Sequelize.BIGINT, allowNull: false, defaultValue: 0 },
      conversions: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      spend: { type: Sequelize.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      measured_at: { type: Sequelize.DATE, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('experiment_measurements', ['variant_id', 'measured_at'], { name: 'idx_experiment_measurements_variant' });
  },
  down: async (queryInterface) => {
    await queryInterface.dropTable('experiment_measurements');
    await queryInterface.dropTable('experiment_variants');
    await queryInterface.dropTable('experiments');
  },
};
