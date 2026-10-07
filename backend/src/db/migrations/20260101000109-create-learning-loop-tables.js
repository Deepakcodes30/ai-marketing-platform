'use strict';

// The learning loop: what the business's real campaigns showed worked and failed (with the evidence and how well each has held up), which learnings each new campaign was
// given, and how each launched campaign did against the ones before it.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const stamps = { created_at: { type: Sequelize.DATE, allowNull: false }, updated_at: { type: Sequelize.DATE, allowNull: false } };
    await queryInterface.createTable('marketing_learnings', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: { type: Sequelize.INTEGER, allowNull: false },
      platform: { type: Sequelize.STRING(10), allowNull: false },
      source: { type: Sequelize.STRING(32), allowNull: false },
      dimension: { type: Sequelize.STRING(48), allowNull: false },
      value: { type: Sequelize.STRING(160), allowNull: false },
      kind: { type: Sequelize.STRING(8), allowNull: false }, // WORKED | FAILED - the direction of the most recent observation
      dedupe_key: { type: Sequelize.CHAR(40), allowNull: false },
      claim: { type: Sequelize.TEXT, allowNull: false },
      scope: { type: Sequelize.JSON, allowNull: true },
      evidence: { type: Sequelize.JSON, allowNull: true },
      status: { type: Sequelize.STRING(14), allowNull: false, defaultValue: 'hypothesis' },
      observations: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 }, // independent 30-day windows it has been seen in
      replications: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 }, // consecutive later windows agreeing with the current direction
      contradictions: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 }, // times the direction flipped
      applied_count: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 }, // assessed campaigns that were given this learning
      better_count: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      worse_count: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      last_basis_key: { type: Sequelize.STRING(24), allowNull: true }, // ISO time of the last COUNTED observation (24 chars) - a new one counts only 30+ days later
      first_observed_at: { type: Sequelize.DATE, allowNull: false },
      last_observed_at: { type: Sequelize.DATE, allowNull: false },
      ...stamps,
    });
    await queryInterface.addIndex('marketing_learnings', ['organization_id', 'dedupe_key'], { unique: true, name: 'uq_marketing_learnings' });
    await queryInterface.addIndex('marketing_learnings', ['organization_id', 'platform', 'status'], { name: 'ix_marketing_learnings_lookup' });

    // Which learnings a campaign was GIVEN - the provenance without which nothing could ever be measured.
    await queryInterface.createTable('learning_applications', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: { type: Sequelize.INTEGER, allowNull: false },
      learning_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'marketing_learnings', key: 'id' }, onDelete: 'CASCADE' },
      platform: { type: Sequelize.STRING(10), allowNull: false },
      target_type: { type: Sequelize.STRING(32), allowNull: false },
      target_id: { type: Sequelize.INTEGER, allowNull: false },
      mode: { type: Sequelize.STRING(12), allowNull: false }, // steer | avoid | experiment
      status_at_time: { type: Sequelize.STRING(14), allowNull: false },
      ...stamps,
    });
    await queryInterface.addIndex('learning_applications', ['learning_id', 'target_type', 'target_id'], { unique: true, name: 'uq_learning_applications' });
    await queryInterface.addIndex('learning_applications', ['target_type', 'target_id'], { name: 'ix_learning_applications_target' });

    await queryInterface.createTable('campaign_assessments', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: { type: Sequelize.INTEGER, allowNull: false },
      platform: { type: Sequelize.STRING(10), allowNull: false },
      target_type: { type: Sequelize.STRING(32), allowNull: false },
      target_id: { type: Sequelize.INTEGER, allowNull: false },
      campaign_resource: { type: Sequelize.STRING(255), allowNull: true },
      goal: { type: Sequelize.STRING(20), allowNull: true },
      window_days: { type: Sequelize.INTEGER, allowNull: false },
      metric: { type: Sequelize.STRING(12), allowNull: true },
      verdict: { type: Sequelize.STRING(14), allowNull: false },
      z: { type: Sequelize.DECIMAL(8, 2), allowNull: true },
      detail: { type: Sequelize.JSON, allowNull: false }, // the numbers behind the verdict, the baseline used, the reasons and caveats
      learnings_applied: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      learnings_updated_at: { type: Sequelize.DATE, allowNull: true }, // set once the verdict has been fed back to the learnings - so it happens exactly once
      assessed_at: { type: Sequelize.DATE, allowNull: false },
      ...stamps,
    });
    await queryInterface.addIndex('campaign_assessments', ['target_type', 'target_id', 'window_days'], { unique: true, name: 'uq_campaign_assessments' });
  },
  down: async (queryInterface) => {
    for (const t of ['campaign_assessments', 'learning_applications', 'marketing_learnings']) await queryInterface.dropTable(t);
  },
};
