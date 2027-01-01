'use strict';

// Admin Phase 2: versioned commercial configuration, purchase snapshots, cost rate versions, audit log and comparison log. Additive only: nothing existing changes.
const T = (S) => ({
  int: (allowNull = false) => ({ type: S.INTEGER, allowNull }),
  str: (n, allowNull = false) => ({ type: S.STRING(n), allowNull }),
  json: () => ({ type: S.JSON, allowNull: true }),
  when: (allowNull = false) => ({ type: S.DATE, allowNull }),
});

const tables = (S) => {
  const { int, str, json, when } = T(S);
  const version = { effective_from: when(), source: str(20), created_by: int(true), created_at: when() };
  return {
    plan_versions: { plan_id: int(), plan_slug: str(60), price_paise: int(true), monthly_credits: int(true), trial_days: int(true), limits: json(), features: json(), ...version },
    action_price_versions: { action_key: str(80), credits: int(), unit: str(20), label: str(120, true), is_active: { type: S.BOOLEAN, allowNull: false }, ...version },
    pack_versions: { pack_id: int(), slug: str(60), credits: int(), price_paise: int(true), is_active: { type: S.BOOLEAN, allowNull: false }, ...version },
    credit_policy_versions: { policies: json(), ...version },
    subscription_terms: { organization_id: int(), plan_id: int(), plan_version_id: int(true), payment_id: int(true), monthly_credits: int(true), price_paise: int(true), months: int(true), limits: json(), features: json(), action_costs: json(), starts_at: when(), ends_at: when(), source: str(20), created_at: when() },
    provider_rate_versions: { provider: str(40), model: str(160), rates: json(), currency: str(3), source_ref: str(300, true), ...version },
    fx_rate_versions: { base: str(3), quote: str(3), rate: { type: S.DECIMAL(14, 6), allowNull: false }, source_ref: str(300, true), ...version },
    admin_audit_log: { actor_user_id: int(true), actor_label: str(120), actor_role: str(30, true), action: str(80), entity_type: str(40), entity_id: str(120, true), previous_value: json(), new_value: json(), reason: str(500, true), ip: str(64, true), session: json(), organization_id: int(true), target_user_id: int(true), created_at: when() },
    pricing_shadow_diffs: { organization_id: int(), action_key: str(80), current_credits: int(), resolved_credits: int(), explanation: str(60), created_at: when() },
  };
};

module.exports = {
  up: async (q, S) => {
    const have = (await q.showAllTables()).map((t) => String(t.tableName || t));
    for (const [name, columns] of Object.entries(tables(S))) {
      if (!have.includes(name)) await q.createTable(name, { id: { type: S.INTEGER, primaryKey: true, autoIncrement: true }, ...columns });
    }
    const index = (t, cols, opts) => q.addIndex(t, cols, opts).catch((e) => { if (!/Duplicate/i.test(e.message)) throw e; });
    await index('action_price_versions', ['action_key', 'effective_from'], { name: 'apv_key' });
    await index('plan_versions', ['plan_id', 'effective_from'], { name: 'pv_plan' });
    await index('subscription_terms', ['organization_id', 'ends_at'], { name: 'st_org' });
    await index('subscription_terms', ['payment_id'], { unique: true, name: 'st_payment' });
  },
  down: async (q, S) => {
    // What was published and what customers bought cannot be worked out again, so once there is any of it, or anything in the audit log, these tables stay. Earlier versions of the code simply do not read them.
    const have = (await q.showAllTables()).map((t) => String(t.tableName || t));
    const counts = Object.entries(tables(S)).filter(([name]) => have.includes(name)).flatMap(([name, c]) => (c.source ? [`(SELECT COUNT(*) FROM ${name} WHERE source IN ('admin', 'purchase'))`] : []));
    if (have.includes('admin_audit_log')) counts.push('(SELECT COUNT(*) FROM admin_audit_log)');
    const [[used]] = counts.length ? await q.sequelize.query(`SELECT ${counts.join(' + ')} AS n`) : [[{ n: 0 }]];
    if (Number(used.n)) { console.log('Price history and audit log are in use: kept.'); return; }
    for (const name of Object.keys(tables(S))) await q.dropTable(name).catch(() => {});
  },
};
