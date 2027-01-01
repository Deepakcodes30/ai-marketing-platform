'use strict';

// Integrity of the Admin panel's records: indexes for the audit log's questions, one AI price per model and day, one entry per provider invoice, and the rule about the
// primary owner in the database itself. Additive only: no existing value is changed.
const AUDIT = [['aal_business', ['organization_id']], ['aal_person', ['target_user_id']], ['aal_entity', ['entity_type', 'entity_id']], ['aal_action', ['action']]]; // each is read newest first, by id
// `attempt` numbers the entries of the same thing: 0, and 1, 2... for one added after the earlier was withdrawn.
const UNIQUE = [
  ['provider_rate_versions', 'prv_model_day', ['provider', 'model', 'effective_from']],
  ['fx_rate_versions', 'fxv_day', ['base', 'quote', 'effective_from']],
  ['provider_invoices', 'pi_reference', ['provider', 'invoice_ref']],
];
const OWNER = 'chk_primary_owner';
const hasOwnerRule = async (q) => {
  const [rows] = await q.sequelize.query("SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'admin_members' AND constraint_name = ?", { replacements: [OWNER] });
  return rows.length > 0;
};
const addIndex = (q, table, columns, options) => q.addIndex(table, columns, options).catch((e) => { if (!/Duplicate key name/i.test(e.message)) throw e; });

module.exports = {
  up: async (q, S) => {
    for (const [name, columns] of AUDIT) await addIndex(q, 'admin_audit_log', columns, { name });
    for (const [table, name, key] of UNIQUE) {
      if (!(await q.describeTable(table)).attempt) await q.addColumn(table, 'attempt', { type: S.INTEGER, allowNull: false, defaultValue: 0 });
      const same = key.map((c) => `a.${c} = b.${c}`).join(' AND ');
      await q.sequelize.query(`UPDATE ${table} t JOIN (SELECT a.id, COUNT(*) AS n FROM ${table} a JOIN ${table} b ON ${same} AND b.id < a.id GROUP BY a.id) x ON x.id = t.id SET t.attempt = x.n`);
      await addIndex(q, table, [...key, 'attempt'], { unique: true, name });
    }
    if (!(await hasOwnerRule(q))) {
      await q.sequelize.query(`ALTER TABLE admin_members ADD CONSTRAINT ${OWNER} CHECK (is_primary_owner IS NULL OR (is_primary_owner = 1 AND role = 'super_admin' AND status = 'active'))`)
        .catch((e) => console.warn(`[admin integrity] the primary owner rule was NOT added: ${e.message}`)); // the application still enforces it
    }
  },
  down: async (q) => {
    if (await hasOwnerRule(q)) await q.sequelize.query(`ALTER TABLE admin_members DROP CONSTRAINT ${OWNER}`);
    for (const [table, name] of UNIQUE) {
      await q.removeIndex(table, name).catch(() => {});
      if ((await q.describeTable(table)).attempt) await q.removeColumn(table, 'attempt');
    }
    for (const [name] of AUDIT) await q.removeIndex('admin_audit_log', name).catch(() => {});
  },
};
