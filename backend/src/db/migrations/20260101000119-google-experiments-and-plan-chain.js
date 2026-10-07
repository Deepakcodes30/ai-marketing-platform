'use strict';

// Migration 119:
//  1. Google experiments: an experiment may now belong to a Google campaign, and a variant may be a Google ad (the Meta ad reference becomes optional).
//  2. CMO plans form a chain: each plan records the plan it follows, and (organization, previous plan) is UNIQUE. Two servers that build the same next plan at the same moment
//     can no longer both save it - the database refuses the second, which then reads the first. (Existing rows are linked in order first.)
//  3. True daily results per Google campaign (google_campaign_daily_insights), like Meta already has. The monitoring snapshots both platforms keep are each a trailing 30-day window, so
//     adding them up counts the same days many times; the optimizer's evidence rules and the CMO's comparisons need real days.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('google_campaign_daily_insights', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      campaign_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'google_campaigns', key: 'id' }, onDelete: 'CASCADE' },
      date: { type: Sequelize.DATEONLY, allowNull: false },
      spend: { type: Sequelize.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      impressions: { type: Sequelize.BIGINT, allowNull: false, defaultValue: 0 },
      clicks: { type: Sequelize.BIGINT, allowNull: false, defaultValue: 0 },
      conversions: { type: Sequelize.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      revenue: { type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('google_campaign_daily_insights', ['campaign_id', 'date'], { unique: true, name: 'uq_google_campaign_daily' });

    await queryInterface.addColumn('experiments', 'google_campaign_id', { type: Sequelize.INTEGER, allowNull: true });
    await queryInterface.addIndex('experiments', ['google_campaign_id', 'status'], { name: 'idx_experiments_google_campaign_status' });
    await queryInterface.changeColumn('experiment_variants', 'meta_ad_id', { type: Sequelize.INTEGER, allowNull: true });
    await queryInterface.addColumn('experiment_variants', 'google_ad_id', { type: Sequelize.INTEGER, allowNull: true });
    await queryInterface.addIndex('experiment_variants', ['google_ad_id'], { name: 'idx_experiment_variants_google_ad' });

    await queryInterface.addColumn('cmo_plans', 'previous_plan_id', { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 });
    await queryInterface.sequelize.query(
      'UPDATE cmo_plans p JOIN (SELECT id, COALESCE(LAG(id) OVER (PARTITION BY organization_id ORDER BY id), 0) AS prev FROM cmo_plans) x ON x.id = p.id SET p.previous_plan_id = x.prev'
    );
    await queryInterface.addIndex('cmo_plans', ['organization_id', 'previous_plan_id'], { unique: true, name: 'uq_cmo_plan_chain' });
  },
  down: async (queryInterface) => {
    await queryInterface.dropTable('google_campaign_daily_insights');
    await queryInterface.removeIndex('cmo_plans', 'uq_cmo_plan_chain');
    await queryInterface.removeColumn('cmo_plans', 'previous_plan_id');
    await queryInterface.removeIndex('experiment_variants', 'idx_experiment_variants_google_ad');
    await queryInterface.removeColumn('experiment_variants', 'google_ad_id');
    await queryInterface.removeIndex('experiments', 'idx_experiments_google_campaign_status');
    await queryInterface.removeColumn('experiments', 'google_campaign_id');
  },
};
