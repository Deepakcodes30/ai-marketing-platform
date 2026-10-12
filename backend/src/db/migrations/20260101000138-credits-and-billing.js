'use strict';

// The credit ledger. Credits are held in LOTS (one per grant: a monthly plan grant, a top-up, a free "comp" grant, a support adjustment); spending takes from the
// lots that expire soonest. Every change is also written to an append-only transaction log, so any balance can be explained from the log alone.
// No foreign keys on the ledger tables on purpose: financial history must outlive a deleted business (same reasoning as ai_usage_events).
const prices = require('../../config/creditPrices.json');

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const q = queryInterface.sequelize;
    const now = new Date();

    // ---- plans: a slug the code can rely on, what the plan grants, and its other limits (stored now; seats / ad accounts are enforced in a later phase)
    await queryInterface.addColumn('plans', 'slug', { type: Sequelize.STRING(40), allowNull: true });
    await queryInterface.addColumn('plans', 'monthly_credits', { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 });
    await queryInterface.addColumn('plans', 'trial_days', { type: Sequelize.INTEGER, allowNull: true });
    await queryInterface.addColumn('plans', 'billing_period', { type: Sequelize.STRING(10), allowNull: false, defaultValue: 'monthly' }); // monthly | one_time
    await queryInterface.addColumn('plans', 'limits', { type: Sequelize.JSON, allowNull: true });
    await queryInterface.addIndex('plans', ['slug'], { name: 'ux_plans_slug', unique: true });

    // existing plans keep their features; Trial and Agency are added and start with the same features as Pro
    const [existing] = await q.query('SELECT id, name FROM plans');
    for (const [slug, p] of Object.entries(prices.plans)) {
      const found = existing.find((e) => e.name.toLowerCase() === p.name.toLowerCase());
      const vals = { slug, credits: p.monthlyCredits, trial: p.trialDays, period: p.billingPeriod, limits: JSON.stringify(p.limits) };
      if (found) {
        await q.query('UPDATE plans SET slug = :slug, monthly_credits = :credits, trial_days = :trial, billing_period = :period, limits = :limits WHERE id = :id', { replacements: { ...vals, id: found.id } });
      } else {
        await queryInterface.bulkInsert('plans', [{ name: p.name, description: null, price_monthly: null, is_active: true, slug, monthly_credits: p.monthlyCredits, trial_days: p.trialDays, billing_period: p.billingPeriod, limits: JSON.stringify(p.limits), created_at: now, updated_at: now }]);
      }
    }
    const [[pro]] = await q.query("SELECT id FROM plans WHERE slug = 'pro'");
    const [newPlans] = await q.query("SELECT id FROM plans WHERE slug IN ('trial','agency')");
    if (pro) {
      for (const np of newPlans) {
        await q.query('INSERT INTO plan_features (plan_id, feature_id, created_at, updated_at) SELECT :np, feature_id, NOW(), NOW() FROM plan_features WHERE plan_id = :pro AND feature_id NOT IN (SELECT feature_id FROM plan_features WHERE plan_id = :np)', { replacements: { np: np.id, pro: pro.id } });
      }
    }

    // ---- one row per business that has billing settings; no row = the platform default mode
    await queryInterface.createTable('billing_accounts', {
      organization_id: { type: Sequelize.INTEGER, primaryKey: true, allowNull: false },
      mode: { type: Sequelize.STRING(8), allowNull: false, defaultValue: 'default' }, // default (follow BILLING_DEFAULT_MODE) | off | shadow | enforce
      comp_plan_id: { type: Sequelize.INTEGER, allowNull: true }, // a free plan granted by an admin (testing, partners)
      comp_until: { type: Sequelize.DATE, allowNull: true }, // null = until revoked
      comp_note: { type: Sequelize.STRING(255), allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });

    await queryInterface.createTable('credit_lots', {
      id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true },
      organization_id: { type: Sequelize.INTEGER, allowNull: false },
      source: { type: Sequelize.STRING(12), allowNull: false }, // plan | topup | comp | adjustment
      granted: { type: Sequelize.INTEGER, allowNull: false },
      remaining: { type: Sequelize.INTEGER, allowNull: false },
      expires_at: { type: Sequelize.DATE, allowNull: true }, // null = never expires (top-ups, if the product decides so)
      idempotency_key: { type: Sequelize.STRING(120), allowNull: false }, // the same grant can never be made twice
      note: { type: Sequelize.STRING(255), allowNull: true },
      created_by: { type: Sequelize.INTEGER, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });
    await queryInterface.addIndex('credit_lots', ['idempotency_key'], { name: 'ux_credit_lots_key', unique: true });
    await queryInterface.addIndex('credit_lots', ['organization_id', 'expires_at'], { name: 'ix_credit_lots_org_expiry' });

    await queryInterface.createTable('credit_holds', {
      id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true },
      organization_id: { type: Sequelize.INTEGER, allowNull: false },
      user_id: { type: Sequelize.INTEGER, allowNull: true },
      action_key: { type: Sequelize.STRING(60), allowNull: false },
      amount: { type: Sequelize.INTEGER, allowNull: false },
      status: { type: Sequelize.STRING(10), allowNull: false, defaultValue: 'held' }, // held | committed | released | refunded
      allocations: { type: Sequelize.JSON, allowNull: false }, // [{ lotId, amount }] - exactly what was taken from where, so a release puts it back
      idempotency_key: { type: Sequelize.STRING(160), allowNull: true },
      request_id: { type: Sequelize.STRING(80), allowNull: true },
      route: { type: Sequelize.STRING(160), allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      settled_at: { type: Sequelize.DATE, allowNull: true },
    });
    await queryInterface.addIndex('credit_holds', ['idempotency_key'], { name: 'ux_credit_holds_key', unique: true });
    await queryInterface.addIndex('credit_holds', ['status', 'created_at'], { name: 'ix_credit_holds_status' });
    await queryInterface.addIndex('credit_holds', ['organization_id', 'created_at'], { name: 'ix_credit_holds_org' });

    await queryInterface.createTable('credit_transactions', {
      id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true },
      organization_id: { type: Sequelize.INTEGER, allowNull: false },
      type: { type: Sequelize.STRING(10), allowNull: false }, // grant | spend | refund | expire | adjust
      amount: { type: Sequelize.INTEGER, allowNull: false }, // signed: grants and refunds are positive, spends and expiries negative
      lot_id: { type: Sequelize.BIGINT, allowNull: true },
      hold_id: { type: Sequelize.BIGINT, allowNull: true },
      action_key: { type: Sequelize.STRING(60), allowNull: true },
      note: { type: Sequelize.STRING(255), allowNull: true },
      created_by: { type: Sequelize.INTEGER, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });
    await queryInterface.addIndex('credit_transactions', ['organization_id', 'id'], { name: 'ix_credit_tx_org' });
    await queryInterface.addIndex('credit_transactions', ['hold_id'], { name: 'ix_credit_tx_hold' });

    await queryInterface.createTable('credit_actions', {
      action_key: { type: Sequelize.STRING(60), primaryKey: true },
      credits: { type: Sequelize.INTEGER, allowNull: false },
      label: { type: Sequelize.STRING(120), allowNull: false },
      is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      provisional: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true }, // true until the price has been checked against real cost
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });
    await queryInterface.bulkInsert('credit_actions', Object.entries(prices.actions).map(([key, a]) => ({ action_key: key, credits: a.credits, label: a.label, is_active: true, provisional: true, created_at: now, updated_at: now })));

    // which priced action a paid provider call was made for, so credits can be compared with real cost
    await queryInterface.addColumn('ai_usage_events', 'action_key', { type: Sequelize.STRING(60), allowNull: true });
    await queryInterface.addIndex('ai_usage_events', ['action_key', 'created_at'], { name: 'ix_ai_usage_action' });
  },

  down: async (queryInterface) => {
    await queryInterface.removeIndex('ai_usage_events', 'ix_ai_usage_action');
    await queryInterface.removeColumn('ai_usage_events', 'action_key');
    for (const t of ['credit_actions', 'credit_transactions', 'credit_holds', 'credit_lots', 'billing_accounts']) await queryInterface.dropTable(t);
    await queryInterface.removeIndex('plans', 'ux_plans_slug');
    for (const c of ['limits', 'billing_period', 'trial_days', 'monthly_credits', 'slug']) await queryInterface.removeColumn('plans', c);
    // The plans and plan_features added for Trial / Agency are left in place: organizations may already be on them.
  },
};
