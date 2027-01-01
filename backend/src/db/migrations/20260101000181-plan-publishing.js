'use strict';

// Admin Phase 4: publishing plan changes. What a checkout showed is kept on the payment, plans can offer their own billing terms and discounts, and a
// scheduled change can be applied or cancelled without editing its version. Additive only: nothing existing changes.
const columns = (S) => [
  ['billing_payments', 'plan_terms', { type: S.JSON, allowNull: true }],
  ['plans', 'term_options', { type: S.JSON, allowNull: true }],
  ['plan_versions', 'term_options', { type: S.JSON, allowNull: true }],
  ['plan_versions', 'is_active', { type: S.BOOLEAN, allowNull: false, defaultValue: true }],
];

module.exports = {
  up: async (q, S) => {
    for (const [table, column, definition] of columns(S)) {
      if (!(await q.describeTable(table))[column]) await q.addColumn(table, column, definition);
    }
    const have = (await q.showAllTables()).map((t) => String(t.tableName || t));
    if (!have.includes('plan_version_events')) {
      // So that versions recorded before this release are not seen as a change. Only while there is no events table yet, which is the first time: later versions say for themselves.
      await q.sequelize.query('UPDATE plan_versions v JOIN plans p ON p.id = v.plan_id SET v.is_active = p.is_active');
      await q.createTable('plan_version_events', {
        id: { type: S.INTEGER, primaryKey: true, autoIncrement: true },
        version_id: { type: S.INTEGER, allowNull: false },
        event: { type: S.STRING(10), allowNull: false },
        actor_user_id: { type: S.INTEGER, allowNull: true },
        created_at: { type: S.DATE, allowNull: false },
      });
    }
    await q.addIndex('plan_version_events', ['version_id', 'event'], { unique: true, name: 'pve_version_event' }).catch((e) => { if (!/Duplicate/i.test(e.message)) throw e; });
  },
  down: async (q, S) => {
    // Once the panel has published a plan or a checkout has kept its terms, this is the record of what was sold and what was cancelled. Dropping it would bring cancelled
    // prices back to life the next time the update runs, so it stays. Earlier versions of the code simply do not read it.
    const [[used]] = await q.sequelize.query("SELECT (SELECT COUNT(*) FROM plan_versions WHERE source = 'admin') + (SELECT COUNT(*) FROM billing_payments WHERE plan_terms IS NOT NULL) AS n");
    if (Number(used.n)) { console.log('Plan history is in use: kept.'); return; }
    await q.dropTable('plan_version_events').catch(() => {});
    for (const [table, column] of columns(S)) if ((await q.describeTable(table))[column]) await q.removeColumn(table, column);
  },
};
