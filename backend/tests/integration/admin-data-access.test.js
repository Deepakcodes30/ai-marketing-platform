// What an administrator's role may read about people, that nothing of the panel is cached, that old sessions go, and the links between tables.
const h = require('../helpers/db');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('../helpers/http');
const { hashPassword } = require('../../src/utils/password.util');
const { encrypt } = require('../../src/utils/tokenEncryption.util');
const totp = require('../../src/utils/totp.util');
const roles = require('../../src/config/adminRoles');
const access = require('../../src/services/admin/access.service');
const links = require('../../src/services/tableLinks.service');
const readiness = require('../../src/services/billingReadiness.service');
const credits = require('../../src/services/credit.service');
const { AdminMember, AdminSession, AdminAuditLog, Organization, CreditTransaction } = h.models;

const PASSWORD = 'correct horse battery staple';
const MARK = `zq${h.unique()}`; // in every personal detail of the test customer, and nowhere else
let api; let passwordHash; let ws; const who = {};
const ok = (r, s = 200) => { assert.equal(r.status, s, JSON.stringify(r.json)); return r.json.data; };
const req = (u, method, url, body) => api.call(method, `/admin${url}`, { token: u.token, body, headers: { 'X-Admin-Session': u.session } });
const admin = async (role) => {
  const u = await h.makeUser({ password_hash: passwordHash, name: 'Admin Person' });
  const secret = roles.MFA_ROLES.includes(role) ? totp.generateSecret() : null;
  await AdminMember.create({ userId: u.id, role, status: 'active', totpSecret: secret && encrypt(secret), totpEnabledAt: secret ? new Date() : null });
  u.session = ok(await api.call('POST', '/admin/session', { token: u.token, body: { password: PASSWORD, ...(secret ? { code: totp.codeAt(secret) } : {}) } })).token;
  return u;
};
const wipe = async () => { for (const t of ['admin_audit_log', 'admin_invitations', 'admin_sessions', 'admin_members']) await h.sequelize.query(`DELETE FROM ${t}`); };

before(async () => {
  api = await start(); passwordHash = await hashPassword(PASSWORD); await wipe();
  for (const role of Object.keys(roles.ROLES)) who[role] = await admin(role);
  ws = await h.makeWorkspace({ name: 'Plain Shop' });
  await h.sequelize.query('UPDATE users SET name = ?, email = ?, last_login_at = NOW() WHERE id = ?', { replacements: [`Name ${MARK}`, `${MARK}@example.com`, ws.owner.id] });
  // everything the team can write in free text, each time naming the person
  const sure = (extra) => ({ reason: `asked by ${MARK}`, password: PASSWORD, ...extra });
  const boss = who.admin;
  const pro = await h.models.Plan.findOne({ where: { slug: 'pro' } });
  ok(await req(boss, 'POST', `/customers/businesses/${ws.org}/free-access`, sure({ planId: pro.id, until: null })));
  ok(await req(boss, 'POST', `/credits/businesses/${ws.org}/adjust`, sure({ direction: 'add', amount: 5, expiresInDays: 30, requestKey: `key-${h.unique()}` })));
  ok(await req(boss, 'POST', `/customers/users/${ws.owner.id}/suspend`, sure({ withBusinesses: true }))); // writes the person's email into the business's history
  ok(await req(boss, 'POST', `/customers/users/${ws.owner.id}/restore`, sure({ withBusinesses: true })));
  await credits.grant({ organizationId: ws.org, source: 'adjustment', amount: 1, idempotencyKey: `n${h.unique()}`, note: `goodwill for ${MARK}` });
  await h.models.BillingAccount.update({ compNote: `friend of ${MARK}` }, { where: { organizationId: ws.org } });
});
after(async () => { await wipe(); await api.close(); await h.sequelize.close(); });

describe('personal details', () => {
  // every address of the panel that only reads, with this customer's ids where it takes one
  const reads = () => {
    const out = [];
    for (const layer of require('../../src/routes/admin.routes').stack) if (layer.route?.methods.get) out.push(layer.route.path);
    const business = (p) => p.replace(':id', ws.org);
    return out.map((p) => (p.includes('/customers/users/:id') ? p.replace(':id', ws.owner.id) : /businesses\/:id/.test(p) ? business(p) : p.replace(':id', '1').replace(':key', 'hook_generate')))
      .concat([`/customers/businesses?search=${MARK}`, `/credits/businesses?search=${MARK}`, '/customers/businesses?search=Plain', '/credits/businesses?search=Plain', '/transactions/credits?search=Plain', `/transactions/payments?search=${MARK}`]);
  };

  test('no answer the analyst can get contains any of them', async () => {
    const urls = reads(); assert.ok(urls.length > 20);
    for (const url of urls) {
      const r = await req(who.analyst, 'GET', url);
      assert.ok([200, 403, 404].includes(r.status), `${url} ${r.status}`);
      assert.ok(!r.text.includes(MARK), `${url}: ${r.text.slice(Math.max(0, r.text.indexOf(MARK) - 120), r.text.indexOf(MARK) + 40)}`);
    }
    for (const url of ['/customers/users', `/customers/users/${ws.owner.id}`]) assert.equal((await req(who.analyst, 'GET', url)).status, 403);
  });

  test('nor can an address be used to find out whether somebody is a customer', async () => {
    for (const url of [`/customers/businesses?search=${MARK}`, `/credits/businesses?search=${MARK}`]) {
      const empty = ok(await req(who.analyst, 'GET', url)); assert.equal((empty.items || empty.businesses).length, 0, url);
      const found = ok(await req(who.support_admin, 'GET', url)); assert.equal((found.items || found.businesses).length, 1, url);
    }
  });

  test('what an analyst does need is still there', async () => {
    const b = ok(await req(who.analyst, 'GET', `/customers/businesses/${ws.org}`));
    assert.deepEqual([b.name, b.members, b.people, b.freeAccess.plan], ['Plain Shop', null, [{ role: 'owner', count: 1 }], 'Pro']);
    assert.deepEqual(b.history.map((e) => e.action), ['customers.business_restored', 'customers.business_suspended', 'customers.free_access_given']);
    assert.equal(b.history[2].next.plan, 'pro');
    const c = ok(await req(who.analyst, 'GET', `/credits/businesses/${ws.org}`));
    assert.ok(c.balance >= 6 && c.history.length); assert.deepEqual(c.adjustments.map((a) => a.credits), [5]);
    assert.ok(ok(await req(who.analyst, 'GET', '/transactions/credits?search=Plain')).items.length);
  });

  test('the roles that help customers still see them', async () => {
    for (const role of ['super_admin', 'admin', 'finance_admin', 'operations_admin', 'support_admin']) {
      assert.equal(ok(await req(who[role], 'GET', `/customers/users/${ws.owner.id}`)).email, `${MARK}@example.com`, role);
      const b = ok(await req(who[role], 'GET', `/customers/businesses/${ws.org}`));
      assert.equal(b.members[0].name, `Name ${MARK}`, role); assert.match(b.history[0].reason, new RegExp(MARK));
    }
  });
});

test('no answer of the panel may be stored: success, refusal, error or unknown address', async () => {
  const visitor = await h.makeUser();
  const answers = {
    200: await req(who.admin, 'GET', `/customers/users/${ws.owner.id}`), 401: await api.call('GET', '/admin/members'), 403: await req(who.analyst, 'GET', '/customers/users'),
    404: await req(who.admin, 'GET', '/nothing-here'), 422: await req(who.admin, 'GET', '/customers/users?status=x'),
  };
  for (const [status, r] of Object.entries(answers)) assert.deepEqual([r.status, r.headers.get('cache-control')], [Number(status), 'no-store']);
  assert.equal((await api.call('POST', '/admin/session', { token: visitor.token, body: { password: 'x' } })).headers.get('cache-control'), 'no-store');
  assert.equal((await api.call('POST', '/admin/invitations/preview', { body: { token: 'a'.repeat(64) } })).headers.get('cache-control'), 'no-store');
});

test('sessions that ended over 30 days ago are deleted; open and recent ones, and the audit log, stay', async () => {
  const day = 86400000; const member = await AdminMember.findOne({ where: { userId: who.admin.id } });
  const session = (ended, revoked) => AdminSession.create({ memberId: member.id, userId: who.admin.id, tokenHash: `${h.unique()}${h.unique()}`, passwordMark: 'x', mfa: false, lastSeenAt: new Date(), expiresAt: new Date(Date.now() + ended * day), revokedAt: revoked === undefined ? null : new Date(Date.now() + revoked * day) });
  const gone = [await session(-31), await session(-40, -40), await session(1, -31)]; const kept = [await session(-29), await session(1), await session(1, -2)];
  const [sessions, log] = [await AdminSession.count(), await AdminAuditLog.count()];
  assert.equal(await access.cleanSessions({ piece: 2 }), gone.length, 'in pieces, until none is left');
  assert.equal(await AdminSession.count(), sessions - gone.length); assert.equal(await AdminAuditLog.count(), log);
  for (const s of kept) assert.ok(await AdminSession.findByPk(s.id));
  ok(await req(who.admin, 'GET', '/customers/businesses')); // whoever is working is not signed out
});

describe('links between tables', () => {
  const q = (sql, replacements) => h.sequelize.query(sql, { replacements });
  const refused = (p) => assert.rejects(p, (e) => ['SequelizeForeignKeyConstraintError', 'SequelizeDatabaseError'].includes(e.name));

  test('all are in place, and the Checks page says so', async () => {
    assert.deepEqual(await links.missing(), []);
    assert.equal((await readiness.dataFindings()).find((i) => i.id === 'table-links').level, 'ok');
  });

  test('a record cannot name something that is not there, nor lose what it names', async () => {
    await refused(CreditTransaction.create({ organizationId: ws.org, type: 'grant', amount: 1, lotId: 999999999 }));
    await refused(AdminMember.create({ userId: 999999999, role: 'analyst', status: 'active' }));
    const [[lot]] = await q('SELECT lot_id id FROM credit_transactions WHERE lot_id IS NOT NULL LIMIT 1');
    await refused(q('DELETE FROM credit_lots WHERE id = ?', [lot.id]));
    await refused(q('DELETE FROM users WHERE id = ?', [who.admin.id])); // an administrator's account
  });

  test('money and history still outlive a deleted business, as intended', async () => {
    const org = await h.makeOrg(); await credits.grant({ organizationId: org, source: 'topup', amount: 3, idempotencyKey: `o${h.unique()}` });
    await Organization.destroy({ where: { id: org } });
    assert.equal(await CreditTransaction.count({ where: { organizationId: org } }), 1);
  });

  test('where old data does not fit, nothing is changed: the link is left out and named until the data is put right', async () => {
    const link = links.LINKS.find((l) => l.name === 'fk_credit_transactions_lot_id');
    await q(`ALTER TABLE credit_transactions DROP FOREIGN KEY ${link.name}`);
    const stray = await CreditTransaction.create({ organizationId: ws.org, type: 'adjust', amount: 0, lotId: 999999999, note: 'stray' });
    try {
      assert.deepEqual(await links.add(), { added: [], skipped: [{ name: link.name, strays: 1 }] });
      assert.equal(Number((await stray.reload()).lotId), 999999999);
      assert.match((await readiness.dataFindings()).find((i) => i.id === 'link-credit_transactions-lot_id').text, /1 row.*npm run db:links/);
    } finally { await q("DELETE FROM credit_transactions WHERE note = 'stray'"); }
    assert.deepEqual(await links.add(), { added: [link.name], skipped: [] });
  });
});
