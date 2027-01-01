// Links between tables that the database itself enforces, beyond those each table was created with. Only between records that make no sense without each other.
//
// Left without one on purpose:
//   the business or person on money, credit, usage and audit records: that history must outlive a deleted business or account
//   created_by / actor on price history: the same
//   price_version_events.version_id: it points at a different table depending on `kind`
// `del`: what happens to the row when the one it names is deleted. RESTRICT refuses that deletion.
const own = () => require('../models').sequelize; // a migration passes its own connection

const LINKS = [
  ['admin_members', 'user_id', 'users', 'RESTRICT'], ['admin_members', 'granted_by', 'users', 'SET NULL'],
  ['admin_sessions', 'member_id', 'admin_members', 'CASCADE'], ['admin_sessions', 'user_id', 'users', 'CASCADE'],
  ['admin_invitations', 'invited_by', 'users', 'RESTRICT'], ['admin_invitations', 'accepted_by', 'users', 'SET NULL'], ['admin_invitations', 'revoked_by', 'users', 'SET NULL'],
  ['plan_versions', 'plan_id', 'plans', 'RESTRICT'], ['plan_version_events', 'version_id', 'plan_versions', 'RESTRICT'], ['pack_versions', 'pack_id', 'credit_packs', 'RESTRICT'],
  ['subscription_terms', 'plan_id', 'plans', 'RESTRICT'], ['subscription_terms', 'plan_version_id', 'plan_versions', 'RESTRICT'], ['subscription_terms', 'payment_id', 'billing_payments', 'RESTRICT'],
  ['billing_accounts', 'comp_plan_id', 'plans', 'RESTRICT'], ['billing_subscriptions', 'plan_id', 'plans', 'RESTRICT'], ['billing_subscriptions', 'last_payment_id', 'billing_payments', 'RESTRICT'],
  ['billing_invoices', 'payment_id', 'billing_payments', 'RESTRICT'], ['billing_credit_notes', 'payment_id', 'billing_payments', 'RESTRICT'], ['billing_credit_notes', 'invoice_id', 'billing_invoices', 'RESTRICT'],
  ['credit_transactions', 'lot_id', 'credit_lots', 'RESTRICT'], ['credit_transactions', 'hold_id', 'credit_holds', 'RESTRICT'],
].map(([table, column, to, del]) => ({ name: `fk_${table}_${column}`, table, column, to, del }));

const missing = async (db = own()) => {
  const [rows] = await db.query('SELECT constraint_name AS name FROM information_schema.referential_constraints WHERE constraint_schema = DATABASE()');
  const have = new Set(rows.map((r) => r.name));
  return LINKS.filter((l) => !have.has(l.name));
};
// rows that name something which is not there
const strays = async (l, db = own()) => {
  const [[{ n }]] = await db.query(`SELECT COUNT(*) AS n FROM \`${l.table}\` t LEFT JOIN \`${l.to}\` p ON p.id = t.\`${l.column}\` WHERE t.\`${l.column}\` IS NOT NULL AND p.id IS NULL`);
  return Number(n);
};

// Adds what is missing. Data is never changed to make a link fit: one that does not fit yet is left out and named, for a person to look at.
// -> { added: [name], skipped: [{ name, strays }] }
const add = async (db = own()) => {
  const out = { added: [], skipped: [] };
  for (const l of await missing(db)) {
    const n = await strays(l, db);
    if (n) { out.skipped.push({ name: l.name, strays: n }); continue; }
    await db.query(`ALTER TABLE \`${l.table}\` ADD CONSTRAINT \`${l.name}\` FOREIGN KEY (\`${l.column}\`) REFERENCES \`${l.to}\` (id) ON DELETE ${l.del}`);
    out.added.push(l.name);
  }
  return out;
};
const remove = async (db = own()) => {
  const absent = new Set((await missing(db)).map((l) => l.name));
  for (const l of LINKS.filter((x) => !absent.has(x.name))) {
    await db.query(`ALTER TABLE \`${l.table}\` DROP FOREIGN KEY \`${l.name}\``);
    const [index] = await db.query(`SHOW INDEX FROM \`${l.table}\` WHERE Key_name = '${l.name}'`); // made by the database for the link, where there was none
    if (index.length) await db.query(`ALTER TABLE \`${l.table}\` DROP INDEX \`${l.name}\``);
  }
};

module.exports = { LINKS, missing, strays, add, remove };
