// The Admin panel's database updates, undone and run again on a real database of their own: the structure comes back exactly, nothing outside the panel changes,
// and an undo that would delete something stops until a backup is confirmed.
require('../helpers/env');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { Sequelize } = require('sequelize');

const DIR = path.join(__dirname, '..', '..', 'src', 'db', 'migrations');
const FIRST = '20260101000179';
const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.js')).sort();
const older = files.filter((f) => f < FIRST); const ours = files.filter((f) => f >= FIRST);
const { DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME } = process.env;
const NAME = `${DB_NAME}_migrations`;
const connect = (name) => new Sequelize(name, DB_USER, DB_PASSWORD || null, { host: DB_HOST, port: Number(DB_PORT), dialect: 'mysql', logging: false });
let server; let db; let qi; const said = []; const real = {};

const up = async (f) => require(path.join(DIR, f)).up(qi, Sequelize);
const down = async (f) => require(path.join(DIR, f)).down(qi, Sequelize);
const undoAll = async () => { for (const f of [...ours].reverse()) await down(f); };
const redoAll = async () => { for (const f of ours) await up(f); };
const q = async (sql, replacements) => (await db.query(sql, { replacements }))[0];
const structure = async () => {
  const one = async (sql) => (await q(sql)).map((r) => Object.values(r).join(' | '));
  return {
    columns: await one('SELECT table_name, column_name, column_type, is_nullable, column_default, extra FROM information_schema.columns WHERE table_schema = DATABASE() ORDER BY 1, 2'),
    indexes: await one('SELECT table_name, index_name, non_unique, GROUP_CONCAT(column_name ORDER BY seq_in_index) FROM information_schema.statistics WHERE table_schema = DATABASE() GROUP BY 1, 2, 3 ORDER BY 1, 2'),
    rules: await one('SELECT table_name, constraint_name, constraint_type FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() ORDER BY 1, 2'),
  };
};
const rowsOf = async (tables) => Object.fromEntries(await Promise.all(tables.map(async (t) => [t, JSON.stringify(await q(`SELECT * FROM ${t} ORDER BY 1`))])));

before(async () => {
  for (const k of ['log', 'warn']) { real[k] = console[k]; console[k] = (...a) => said.push(a.join(' ')); }
  server = connect(''); await server.query(`DROP DATABASE IF EXISTS \`${NAME}\``); await server.query(`CREATE DATABASE \`${NAME}\` CHARACTER SET utf8mb4`);
  db = connect(NAME); qi = db.getQueryInterface();
  for (const f of older) await up(f);
});
after(async () => { Object.assign(console, real); delete process.env.CONFIRM_DATABASE_BACKUP; await db?.close(); await server?.query(`DROP DATABASE IF EXISTS \`${NAME}\``); await server?.close(); });

describe('the Admin updates', () => {
  let first; let original;
  test('run, run twice, are undone to exactly what was there before, and run again to exactly the same', async () => {
    first = await structure(); original = await rowsOf(['plans', 'features', 'plan_features', 'credit_actions', 'credit_packs']);
    await redoAll(); const full = await structure();
    await redoAll(); assert.deepEqual(await structure(), full, 'a second run changes nothing');
    await undoAll(); assert.deepEqual(await structure(), first);
    assert.deepEqual(await rowsOf(Object.keys(original)), original);
    await redoAll(); assert.deepEqual(await structure(), full);
    assert.deepEqual(said.filter((s) => /NOT added/.test(s)), []);
  });

  test('with records in them: an undo that deletes stops first and says what; the rest is kept and comes back as it was', async () => {
    const now = new Date();
    await q("INSERT INTO users (id, name, email, password_hash, status, created_at, updated_at) VALUES (1, 'A', 'a@example.test', 'x', 'active', NOW(), NOW()), (2, 'B', 'b@example.test', 'x', 'suspended', NOW(), NOW())");
    await q("INSERT INTO admin_members (user_id, role, status, is_primary_owner, created_at, updated_at) VALUES (1, 'super_admin', 'active', 1, NOW(), NOW())");
    await q("INSERT INTO admin_audit_log (actor_label, action, entity_type, target_user_id, created_at) VALUES ('server:cli', 'admin.bootstrapped', 'admin_member', 1, NOW())");
    await q("INSERT INTO action_price_versions (action_key, credits, unit, is_active, effective_from, source, created_at) VALUES ('x', 9, 'per_request', 1, ?, 'admin', NOW())", [now]);
    await q("INSERT INTO price_version_events (kind, version_id, event, created_at) VALUES ('action', 1, 'cancelled', NOW())");
    for (const [attempt, rate] of [[0, 300], [1, 3]]) await q("INSERT INTO fx_rate_versions (base, quote, rate, effective_from, attempt, source, created_at) VALUES ('USD', 'INR', ?, '2026-01-01', ?, 'admin', NOW())", [rate, attempt]);
    await q("INSERT INTO provider_invoices (provider, period_start, period_end, amount_micros, currency, invoice_ref, created_at) VALUES ('gemini', '2026-01-01', '2026-01-31', 5, 'USD', 'I-1', NOW())");

    const destructive = { 185: /1 primary owner mark/, 184: /1 suspension\(s\) in users/, 183: /1 provider invoice/, 180: /1 administrator/ };
    const history = ['admin_audit_log', 'action_price_versions', 'price_version_events', 'fx_rate_versions']; const kept = await rowsOf(history); const untouched = await rowsOf(['plans', 'credit_actions', 'credit_packs']); const full = await structure();
    for (const f of [...ours].reverse()) {
      const why = destructive[Number(f.slice(0, 14)) - 20260101000000];
      if (why) {
        const [shape, data] = [await structure(), await rowsOf(['admin_members', 'users'])];
        await assert.rejects(() => down(f), (e) => /nothing was changed/.test(e.message) && why.test(e.message) && /CONFIRM_DATABASE_BACKUP=yes/.test(e.message), f);
        assert.deepEqual([await structure(), await rowsOf(['admin_members', 'users'])], [shape, data], `${f} changed nothing`);
      }
      process.env.CONFIRM_DATABASE_BACKUP = 'yes'; await down(f); delete process.env.CONFIRM_DATABASE_BACKUP;
    }
    await redoAll();
    assert.deepEqual(await structure(), full); assert.deepEqual(await rowsOf(history), kept, 'history, with the cancelled price still cancelled');
    assert.deepEqual(await rowsOf(Object.keys(untouched)), untouched);
    assert.equal((await q('SELECT COUNT(*) n FROM admin_members'))[0].n, 0, 'administrators are really gone, as the message said');
  });

  test('prices entered twice for one day before this rule are kept, numbered, and no longer possible', async () => {
    const last = ours[ours.length - 1]; await down(last);
    for (const rate of [80, 81]) await q("INSERT INTO fx_rate_versions (base, quote, rate, effective_from, source, created_at) VALUES ('USD', 'INR', ?, '2026-03-01', 'admin', NOW())", [rate]);
    await up(last);
    assert.deepEqual((await q("SELECT rate, attempt FROM fx_rate_versions WHERE effective_from = '2026-03-01' ORDER BY id")).map((r) => [Number(r.rate), r.attempt]), [[80, 0], [81, 1]]);
    await assert.rejects(() => q("INSERT INTO fx_rate_versions (base, quote, rate, effective_from, source, created_at) VALUES ('USD', 'INR', 82, '2026-03-01', 'admin', NOW())"), { name: 'SequelizeUniqueConstraintError' });
  });
});
