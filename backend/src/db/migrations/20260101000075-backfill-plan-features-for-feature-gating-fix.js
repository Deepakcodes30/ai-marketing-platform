'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    // Pick the highest-tier existing plan as the "everything included"
    // plan to backfill with - real production plans should be
    // deliberately curated per-tier afterward, but this must not leave
    // any current organization worse off than it was under the old
    // fail-open behavior.
    const [plans] = await queryInterface.sequelize.query(
      'SELECT id FROM plans ORDER BY price_monthly DESC, id DESC LIMIT 1'
    );
    if (!plans.length) return; // no plans exist yet - nothing to backfill safely

    const topPlanId = plans[0].id;

    const [features] = await queryInterface.sequelize.query('SELECT id FROM features');
    const now = new Date();
    for (const feature of features) {
      const [existing] = await queryInterface.sequelize.query(
        'SELECT id FROM plan_features WHERE plan_id = :planId AND feature_id = :featureId',
        { replacements: { planId: topPlanId, featureId: feature.id } }
      );
      if (!existing.length) {
        await queryInterface.bulkInsert('plan_features', [
          { plan_id: topPlanId, feature_id: feature.id, created_at: now, updated_at: now },
        ]);
      }
    }

    await queryInterface.sequelize.query('UPDATE organizations SET plan_id = :planId WHERE plan_id IS NULL', {
      replacements: { planId: topPlanId },
    });
  },

  down: async () => {
    // Deliberately no-op - reversing this would mean stripping features
    // from a real plan and unassigning real organizations' plans, which
    // is destructive and not something a rollback should do silently.
  },
};
