// What keeps the Admin panel's records sound: roles that come from one place, one primary owner, one price per model and day, indexes for the audit log.
const h = require('../helpers/db');
const { test, describe, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { start } = require('../helpers/http');
const { hashPassword } = require('../../src/utils/password.util');
const { signAccessToken } = require('../../src/utils/jwt.util');
const roles = require('../../src/services/admin/roles.service');
const team = require('../../src/services/admin/team.service');
const { requireAdmin } = require('../../src/middlewares/requireAdmin.middleware');
const config = require('../../src/config/adminRoles');
const { AdminMember, AdminAuditLog } = h.models;

const PASSWORD = 'correct horse battery staple';
const TABLES = ['provider_rate_versions', 'fx_rate_versions', 'provider_invoices', 'price_version_events', 'admin_audit_log', 'admin_sessions', 'admin_invitations', 'admin_members'];
const wipe = async () => { for (const t of TABLES) await h.sequelize.query(`DELETE FROM ${t}`); };
const q = async (sql, replacements) => (await h.sequelize.query(sql, { replacements }))[0];
let api; let passwordHash;
const ok = (r, s = 200) => { assert.equal(r.status, s, JSON.stringify(r.json)); return r.json.data; };
const codeOf = (r) => r.json?.error?.code;
const person = async (extra = {}) => { const u = await h.makeUser({ password_hash: passwordHash, name: 'Admin Person', is_email_verified: 1, ...extra }); u.token = signAccessToken({ sub: u.id }); return u; };
const admin = async (role) => { const u = await person(); await AdminMember.create({ userId: u.id, role, status: 'active' }); return u; };
const signIn = (u) => api.call('POST', '/admin/session', { token: u.token, body: { password: PASSWORD } });
const open = async (u) => { u.session = ok(await signIn(u)).token; return u; };
const req = (u, m, p, body) => api.call(m, `/admin${p}`, { token: u.token, body, headers: { 'X-Admin-Session': u.session } });
const sure = (x) => ({ reason: 'test', password: PASSWORD, ...x });

before(async () => { api = await start(); passwordHash = await hashPassword(PASSWORD); });
beforeEach(wipe);
after(async () => { await wipe(); await api.close(); await h.sequelize.close(); });

describe('a role that is not one of the six', () => {
  const extra = { key: 'content_lead', label: 'Content Lead', permissions: ['customers.view', 'credits.view', 'credits.adjust', 'admins.manage', 'made.up'], mfa: false, limits: { creditAdjustment: 5 } };
  const withRole = async (role, work) => { const undo = roles.useSource(async () => [...config.builtIn(), role]); try { return await work(); } finally { undo(); } };

  test('works everywhere once the one source of roles knows it: routes, screens, limits, labels', async () => {
    await withRole(extra, async () => {
      const u = await open(await admin('content_lead'));
      const me = ok(await req(u, 'GET', '/me')).admin;
      assert.deepEqual([me.roleLabel, me.mfaRequired, me.permissions], ['Content Lead', false, ['credits.view', 'credits.adjust', 'customers.view']]);
      ok(await req(u, 'GET', '/customers/businesses')); ok(await req(u, 'GET', '/credits/catalog'));
      for (const p of ['/pricing/plans', '/audit-log', '/customers/users', '/providers/prices']) assert.equal((await req(u, 'GET', p)).status, 403, p);
      const org = await h.makeOrg({ name: 'Shop' });
      const page = ok(await req(u, 'GET', `/credits/businesses/${org}`)); assert.equal(page.maxAdjustment, 5);
      const over = await req(u, 'POST', `/credits/businesses/${org}/adjust`, sure({ direction: 'add', amount: 6, requestKey: 'k'.repeat(20) }));
      assert.ok(over.status === 403 || over.status === 422, over.text);
      assert.equal(ok(await req(u, 'GET', '/dashboard')).money, null);
    });
  });

  test('can never manage administrators, whatever its definition says', async () => {
    await withRole(extra, async () => {
      const u = await open(await admin('content_lead'));
      assert.equal((await req(u, 'GET', '/members')).status, 403);
      assert.equal((await req(u, 'POST', '/invitations', sure({ email: 'x@example.test', role: 'admin' }))).status, 403);
    });
  });

  test('two-factor sign-in follows its definition', async () => {
    await withRole({ ...extra, mfa: true }, async () => assert.equal(codeOf(await signIn(await admin('content_lead'))), 'MFA_SETUP_REQUIRED'));
  });

  test('that no longer exists gives nothing at once, also to somebody signed in', async () => {
    const u = await admin('content_lead');
    await withRole(extra, async () => { await open(u); ok(await req(u, 'GET', '/customers/businesses')); });
    assert.ok([401, 403].includes((await req(u, 'GET', '/customers/businesses')).status));
    assert.deepEqual((await roles.accessOf('content_lead')).permissions, []);
  });

  test('cannot be given to anybody while it does not exist', async () => {
    const boss = await admin('super_admin'); const actor = { user: { id: boss.id, email: 'b@example.test' }, member: { role: 'super_admin' }, ctx: {} };
    await assert.rejects(() => team.invite(actor, sure({ email: 'x@example.test', role: 'content_lead' })), { code: 'VALIDATION_ERROR' });
    await assert.rejects(() => team.updateMember(actor, 1, sure({ role: 'content_lead' })), { code: 'VALIDATION_ERROR' });
  });
});

describe('the one source of roles', () => {
  test('the six roles give exactly what the configuration says', async () => {
    for (const key of Object.keys(config.ROLES)) {
      const a = await roles.accessOf(key);
      assert.deepEqual([a.label, a.permissions, a.mfaRequired, a.limit('creditAdjustment')], [config.ROLES[key], config.permissionsOf(key), config.MFA_ROLES.includes(key), config.LIMITS[key]?.creditAdjustment ?? null], key);
    }
  });
  test('nothing else reads the configuration or decides by a role’s name', () => {
    const src = path.join(__dirname, '..', '..', 'src');
    const files = fs.readdirSync(src, { recursive: true }).filter((f) => f.endsWith('.js'));
    const text = (f) => fs.readFileSync(path.join(src, f), 'utf8');
    assert.deepEqual(files.filter((f) => /config\/adminRoles'\)/.test(text(f))), ['services/admin/roles.service.js']);
    const named = files.filter((f) => /finance_admin|operations_admin|support_admin/.test(text(f)));
    assert.deepEqual(named, ['config/adminRoles.js']);
  });
  test('a route cannot ask for a permission that does not exist', () => {
    assert.throws(() => requireAdmin('pricing.pubish'), /Unknown admin permission/);
  });
});

describe('the primary owner', () => {
  test('the server command run twice, or by two people at once, makes one owner', async () => {
    const mail = async (u) => (await h.models.User.findByPk(u.id)).email;
    for (let i = 0; i < 25; i += 1) { // the same person, at the same moment
      await wipe(); const address = await mail(await person());
      const both = await Promise.all([team.bootstrap(address), team.bootstrap(address), team.bootstrap(address)]);
      assert.deepEqual([both.filter((r) => !r.already).length, await AdminMember.count(), await AdminAuditLog.count()], [1, 1, 1]);
    }
    await wipe(); const [a, b] = [await person(), await person()];
    const results = await Promise.allSettled([team.bootstrap(await mail(a)), team.bootstrap(await mail(b)), team.bootstrap(await mail(a))]);
    for (const r of results) if (r.status === 'rejected') assert.match(r.reason.message, /already exists/);
    assert.deepEqual([await AdminMember.count(), await AdminMember.count({ where: { isPrimaryOwner: true, role: 'super_admin', status: 'active' } }), await AdminAuditLog.count({ where: { action: 'admin.bootstrapped' } })], [1, 1, 1]);
    const owner = (await AdminMember.findOne()).userId === a.id ? a : b;
    assert.equal((await team.bootstrap(await mail(owner))).already, true);
    assert.equal(await AdminAuditLog.count(), 1);
  });

  test('the database itself refuses a second one, and one who is not an active Super Admin', async () => {
    const u = await person(); await AdminMember.create({ userId: u.id, role: 'super_admin', status: 'active', isPrimaryOwner: true }); const other = await admin('admin');
    for (const change of ["role = 'analyst'", "status = 'suspended'", "status = 'removed'", 'is_primary_owner = 0']) await assert.rejects(() => q(`UPDATE admin_members SET ${change} WHERE user_id = ?`, [u.id]), /chk_primary_owner/, change);
    await assert.rejects(() => q('UPDATE admin_members SET is_primary_owner = 1 WHERE user_id = ?', [other.id]), /chk_primary_owner|Duplicate|Validation/);
    await assert.rejects(() => q('DELETE FROM users WHERE id = ?', [u.id]), /foreign key/i);
  });
});

describe('one of each', () => {
  const rate = (u, price, x = {}) => req(u, 'POST', '/providers/rates', sure({ provider: 'gemini', model: 'm-1', currency: 'USD', prices: { inputPerMTok: price }, effectiveFrom: '2026-01-01', source: 'price page', ...x }));
  const fx = (u, value, x = {}) => req(u, 'POST', '/providers/fx', sure({ rate: value, effectiveFrom: '2026-01-01', source: 'bank', ...x }));
  const invoice = (u, amount, x = {}) => req(u, 'POST', '/providers/invoices', sure({ provider: 'gemini', periodStart: '2026-01-01', periodEnd: '2026-01-31', amount, currency: 'USD', reference: 'INV-1', ...x }));
  const withdraw = (u, kind, id) => req(u, 'POST', `/providers/versions/${kind}/${id}/withdraw`, sure());

  test('price per model and day, and rate per day; a withdrawn one makes room, other days and models are free', async () => {
    const u = await open(await admin('admin'));
    for (const [add, kind] of [[rate, 'rate'], [fx, 'fx']]) for (let round = 0; round < 3; round += 1) {
      const first = ok(await add(u, 3 + round)); const again = await add(u, 4);
      assert.deepEqual([again.status, codeOf(again)], [409, 'DUPLICATE_DATE']); assert.match(again.json.error.message, /Withdraw it first/);
      if (round < 2) ok(await withdraw(u, kind, first.versionId));
    }
    ok(await rate(u, 9, { effectiveFrom: '2026-01-02' })); ok(await rate(u, 9, { model: 'm-2' })); ok(await fx(u, 91, { effectiveFrom: '2026-01-02' }));
    assert.deepEqual((await q("SELECT attempt FROM provider_rate_versions WHERE model = 'm-1' ORDER BY id")).map((r) => r.attempt), [0, 1, 2, 0]);
  });

  test('two people saving at the same moment: one is saved, the other is told', async () => {
    for (const [add, code] of [[rate, 'DUPLICATE_DATE'], [fx, 'DUPLICATE_DATE'], [invoice, 'DUPLICATE_INVOICE']]) for (let i = 0; i < 4; i += 1) {
      const [a, b] = [await open(await admin('admin')), await open(await admin('admin'))];
      const x = add === invoice ? { reference: `R${i}` } : { effectiveFrom: `2026-02-0${i + 1}` };
      const both = await Promise.all([add(a, 3, x), add(b, 300, x)]);
      assert.deepEqual(both.map((r) => codeOf(r) || r.status).sort(), [200, code], both.map((r) => r.text).join(' '));
    }
    assert.deepEqual([(await q('SELECT COUNT(*) n FROM provider_rate_versions'))[0].n, (await q('SELECT COUNT(*) n FROM fx_rate_versions'))[0].n, (await q('SELECT COUNT(*) n FROM provider_invoices'))[0].n], [4, 4, 4]);
    assert.equal(await AdminAuditLog.count({ where: { action: ['costs.rate_published', 'costs.fx_published', 'costs.invoice_added'] } }), 12, 'nothing is logged for the one refused');
  });
});

describe('looking things up', () => {
  test('the questions asked of the audit log and of paid terms use an index', async () => {
    const rows = []; for (let i = 0; i < 3000; i += 1) rows.push({ actorLabel: 'x', action: ['a.b', 'pricing.published', 'customers.suspended'][i % 3 && i % 50 ? 0 : i % 3], entityType: 'plan', entityId: String(i % 300), organizationId: i % 400, targetUserId: i % 400 });
    await AdminAuditLog.bulkCreate(rows); await q('ANALYZE TABLE admin_audit_log');
    const key = async (sql) => (await q(`EXPLAIN ${sql}`))[0].key;
    const log = (where) => key(`SELECT * FROM admin_audit_log WHERE ${where} ORDER BY id DESC LIMIT 20`);
    assert.equal(await log('organization_id = 7'), 'aal_business'); assert.equal(await log('target_user_id = 7'), 'aal_person');
    assert.equal(await log("entity_type = 'plan' AND entity_id = '7'"), 'aal_entity');
    assert.equal(await log('id < 999999'), 'PRIMARY', 'the whole log, newest first');
    for (const [table, name, columns] of [['subscription_terms', 'st_org', 'organization_id,ends_at'], ['subscription_terms', 'st_payment', 'payment_id'], ['plan_version_events', 'pve_version_event', 'version_id,event'], ['admin_audit_log', 'aal_action', 'action']]) {
      assert.equal((await q('SELECT GROUP_CONCAT(column_name ORDER BY seq_in_index) c FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ?', [table, name]))[0].c, columns, name);
    }
  });
});
