// Admin Phase 3: who gets into the Admin panel, and what each role may do there. Everything goes through the real HTTP routes.
const h = require('../helpers/db');
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { start } = require('../helpers/http');
const { listRoutes } = require('../helpers/routes');
const { hashPassword } = require('../../src/utils/password.util');
const { encrypt } = require('../../src/utils/tokenEncryption.util');
const totp = require('../../src/utils/totp.util');
const email = require('../../src/services/email.service');
const team = require('../../src/services/admin/team.service');
const roles = require('../../src/config/adminRoles');
const { AdminMember, AdminInvitation, AdminSession, AdminAuditLog, User } = h.models;

const PASSWORD = 'correct horse battery staple';
const ALL = Object.keys(roles.ROLES);
let api; let passwordHash; let mails;
const originals = { invite: email.sendAdminInvitationEmail, security: email.sendAdminSecurityEmail };

const wipe = async () => { for (const t of ['admin_sessions', 'admin_invitations', 'admin_members', 'admin_audit_log']) await h.sequelize.query(`DELETE FROM ${t}`); };
before(async () => { api = await start(); passwordHash = await hashPassword(PASSWORD); await wipe(); });
after(async () => { await wipe(); await api.close(); await h.sequelize.close(); });
beforeEach(() => {
  mails = [];
  email.sendAdminInvitationEmail = async (m) => { mails.push({ kind: 'invite', ...m }); };
  email.sendAdminSecurityEmail = async (m) => { mails.push({ kind: 'security', ...m }); };
});
afterEach(() => { email.sendAdminInvitationEmail = originals.invite; email.sendAdminSecurityEmail = originals.security; });

const person = async (values = {}) => h.makeUser({ password_hash: passwordHash, name: 'Test Person', ...values });
const emailOf = async (u) => (await User.findByPk(u.id)).email;
const req = (u, method, url, body, session) => api.call(method, `/admin${url}`, { token: u && u.token, body, headers: session || u?.session ? { 'X-Admin-Session': session || u.session } : {} });
const codeOf = (r) => r.json && r.json.error && r.json.error.code;
const ok = (r) => { assert.equal(r.status, 200, JSON.stringify(r.json)); return r.json.data; };

// An administrator who has already accepted (and, for the roles that need it, set up two-factor), with an open admin session.
const admin = async (role, { mfa = roles.MFA_ROLES.includes(role), signIn = true } = {}) => {
  const u = await person();
  const secret = mfa ? totp.generateSecret() : null;
  const member = await AdminMember.create({ userId: u.id, role, status: 'active', totpSecret: secret && encrypt(secret), totpEnabledAt: secret ? new Date() : null });
  const a = { ...u, member, secret, email: await emailOf(u) };
  if (signIn) a.session = ok(await req(a, 'POST', '/session', { password: PASSWORD, ...(secret ? { code: totp.codeAt(secret) } : {}) })).token;
  return a;
};
const change = (extra = {}) => ({ reason: 'test change', password: PASSWORD, ...extra });

const invite = async (boss, address, role = 'analyst') => {
  ok(await req(boss, 'POST', '/invitations', change({ email: address, role })));
  return mails.filter((m) => m.kind === 'invite').at(-1).rawToken;
};

describe('the permission table', () => {
  test('matches the approved matrix', () => {
    const who = (p) => ALL.filter((r) => roles.can(r, p));
    assert.deepEqual(who('admins.manage'), ['super_admin']);
    assert.deepEqual(who('pricing.publish'), ['super_admin', 'admin', 'finance_admin']);
    assert.deepEqual(who('credits.adjust'), ['super_admin', 'admin', 'finance_admin', 'support_admin']);
    assert.deepEqual(who('access.complimentary'), ['super_admin', 'admin', 'operations_admin']);
    assert.deepEqual(who('customers.pii.view'), ALL.filter((r) => r !== 'analyst'));
    assert.deepEqual(who('accounts.suspend'), ['super_admin', 'admin', 'operations_admin']);
    assert.deepEqual(who('providers.manage'), ['super_admin', 'admin', 'finance_admin']);
    assert.equal(roles.LIMITS.support_admin.creditAdjustment, 100);
    for (const p of Object.keys(roles.PERMISSIONS)) assert.equal(roles.can('analyst', p), p.endsWith('.view') && !['audit.view', 'customers.pii.view'].includes(p), `analyst is read only: ${p}`);
    assert.deepEqual(roles.MFA_ROLES, ['super_admin', 'finance_admin']);
  });
});

describe('who can reach the panel', () => {
  // every /admin route that needs an administrator, with the permission it needs (null = any administrator)
  const GUARDED = [
    ['DELETE', '/session', null], ['GET', '/members', 'admins.manage'], ['POST', '/invitations', 'admins.manage'], ['POST', '/invitations/1/revoke', 'admins.manage'],
    ['PATCH', '/members/1', 'admins.manage'], ['POST', '/members/1/reset-mfa', 'admins.manage'], ['GET', '/audit-log', 'audit.view'],
    ['GET', '/pricing/plans', 'pricing.view'], ['GET', '/pricing/plans/1/history', 'pricing.view'], ['POST', '/pricing/plans/1/preview', 'pricing.publish'],
    ['POST', '/pricing/plans/1/publish', 'pricing.publish'], ['POST', '/pricing/versions/1/cancel', 'pricing.publish'],
    ['GET', '/credits/catalog', 'credits.view'], ['GET', '/credits/actions/1/history', 'credits.view'], ['POST', '/credits/actions/1/preview', 'pricing.publish'],
    ['POST', '/credits/actions/1/publish', 'pricing.publish'], ['POST', '/credits/packs', 'pricing.publish'], ['GET', '/credits/packs/1/history', 'credits.view'],
    ['POST', '/credits/packs/1/preview', 'pricing.publish'], ['POST', '/credits/packs/1/publish', 'pricing.publish'], ['GET', '/credits/rules/history', 'credits.view'],
    ['POST', '/credits/rules/preview', 'pricing.publish'], ['POST', '/credits/rules/publish', 'pricing.publish'], ['POST', '/credits/versions/1/1/cancel', 'pricing.publish'],
    ['GET', '/credits/businesses', 'credits.view'], ['GET', '/credits/businesses/1', 'credits.view'], ['POST', '/credits/businesses/1/adjust', 'credits.adjust'],
    ['GET', '/credits/check', 'credits.view'],
    ['GET', '/providers/overview', 'providers.view'], ['GET', '/providers/actions', 'providers.view'], ['GET', '/providers/prices', 'providers.view'], ['GET', '/providers/invoices', 'providers.view'],
    ['POST', '/providers/rates', 'providers.manage'], ['POST', '/providers/fx', 'providers.manage'], ['POST', '/providers/versions/1/1/withdraw', 'providers.manage'],
    ['POST', '/providers/recalculate/preview', 'providers.manage'], ['POST', '/providers/recalculate', 'providers.manage'],
    ['POST', '/providers/invoices', 'providers.manage'], ['POST', '/providers/invoices/1/remove', 'providers.manage'],
    ['GET', '/customers/users', 'customers.pii.view'], ['GET', '/customers/users/1', 'customers.pii.view'], ['POST', '/customers/users/1/suspend', 'accounts.suspend'], ['POST', '/customers/users/1/restore', 'accounts.suspend'],
    ['GET', '/customers/businesses', 'customers.view'], ['GET', '/customers/businesses/1', 'customers.view'], ['POST', '/customers/businesses/1/suspend', 'accounts.suspend'], ['POST', '/customers/businesses/1/restore', 'accounts.suspend'],
    ['POST', '/customers/businesses/1/free-access', 'access.complimentary'], ['POST', '/customers/businesses/1/free-access/end', 'access.complimentary'],
    ['GET', '/dashboard', null], ['GET', '/checks', 'system.check'], ['POST', '/checks/confirm-prices', 'pricing.publish'],
    ['GET', '/transactions/payments', 'transactions.view'], ['GET', '/transactions/credits', 'transactions.view'],
  ];
  const OPEN_TO_SIGNED_IN = ['GET /me', 'POST /invitations/accept', 'POST /mfa/setup', 'POST /mfa/enable', 'POST /session'];

  test('every admin route is listed here, so a new one cannot be added without a permission check', () => {
    const found = listRoutes(api.app).filter((r) => r.path.startsWith('/api/v1/admin/')).map((r) => `${r.method} ${r.path.replace('/api/v1/admin', '').replace(/:[A-Za-z]+/g, '1')}`).sort();
    assert.deepEqual(found, [...GUARDED.map(([m, u]) => `${m} ${u}`), ...OPEN_TO_SIGNED_IN, 'POST /invitations/preview'].sort());
  });

  test('an ordinary account, even one with the old platform-admin flag, gets nowhere', async () => {
    const owner = await h.makeWorkspace();
    const flagged = await person({ is_platform_admin: 1 });
    for (const u of [owner.owner, flagged]) {
      assert.deepEqual(ok(await req(u, 'GET', '/me')), { admin: null });
      for (const [method, url] of GUARDED) {
        const r = await req(u, method, url, method === 'GET' ? undefined : change(), 'a'.repeat(64));
        assert.deepEqual([r.status, codeOf(r)], [403, 'FORBIDDEN'], `${method} ${url}`);
      }
      assert.equal(codeOf(await req(u, 'POST', '/session', { password: PASSWORD })), 'FORBIDDEN');
    }
  });

  test('an administrator without an admin session is asked to sign in to the panel', async () => {
    const a = await admin('super_admin', { signIn: false });
    for (const [method, url] of GUARDED) {
      const r = await req(a, method, url, method === 'GET' ? undefined : change());
      assert.deepEqual([r.status, codeOf(r)], [403, 'ADMIN_SESSION_REQUIRED'], `${method} ${url}`);
    }
  });

  test('each role is allowed exactly what its permissions say', async () => {
    const results = [];
    for (const role of ALL) {
      const a = await admin(role);
      for (const [method, url, permission] of GUARDED.filter((g) => g[2])) {
        const r = await req(a, method, url, method === 'GET' ? undefined : {});
        const blocked = r.status === 403 && codeOf(r) === 'FORBIDDEN';
        if (blocked === roles.can(role, permission)) results.push(`${role} ${method} ${url} -> ${r.status} ${codeOf(r)}`);
      }
      const me = ok(await req(a, 'GET', '/me')).admin;
      assert.deepEqual([me.role, me.permissions], [role, roles.permissionsOf(role)]);
    }
    assert.deepEqual(results, []);
  });
});

describe('the first Super Admin', () => {
  before(wipe);
  test('needs an existing, verified account, works once, and the address is never a bypass', async () => {
    await assert.rejects(() => team.bootstrap(''), /ADMIN_SUPER_EMAIL/);
    await assert.rejects(() => team.bootstrap('nobody@example.test'), /no account/);
    const unverified = await person({ is_email_verified: 0 });
    await assert.rejects(async () => team.bootstrap(await emailOf(unverified)), /not verified/);

    const outside = await person({ password_hash: null, auth_provider: 'google' });
    await assert.rejects(async () => team.bootstrap(await emailOf(outside)), /has no password.*Forgot password/);
    assert.equal(await AdminMember.count(), 0);

    const first = await person();
    const address = await emailOf(first);
    process.env.ADMIN_SUPER_EMAIL = address;
    assert.deepEqual(ok(await req(first, 'GET', '/me')), { admin: null }, 'naming the address in the environment gives nothing by itself');
    const run = () => execFileSync(process.execPath, [path.join(__dirname, '..', '..', 'scripts', 'admin.js'), 'bootstrap'], { env: process.env, encoding: 'utf8', stdio: 'pipe', cwd: path.join(__dirname, '..', '..') });
    assert.match(run(), /is now Super Admin/);
    assert.equal(ok(await req(first, 'GET', '/me')).admin.role, 'super_admin');
    assert.match(run(), /already Super Admin.*Nothing was changed/, 'running it again is harmless');
    const other = await person();
    process.env.ADMIN_SUPER_EMAIL = await emailOf(other);
    await assert.rejects(async () => team.bootstrap(await emailOf(other)), /already exists/);
    delete process.env.ADMIN_SUPER_EMAIL;
    assert.equal(await AdminAuditLog.count({ where: { action: 'admin.bootstrapped' } }), 1);
  });

  test('nothing the server runs on a request reads ADMIN_SUPER_EMAIL', () => {
    const src = path.join(__dirname, '..', '..', 'src');
    const readers = fs.readdirSync(src, { recursive: true }).filter((f) => f.endsWith('.js') && /process\.env\.ADMIN_SUPER_EMAIL|env\.admin/.test(fs.readFileSync(path.join(src, f), 'utf8')));
    assert.deepEqual(readers, []);
  });
});

describe('two-factor sign-in', () => {
  test('the code calculation matches the published RFC 6238 examples', () => {
    const secret = totp.base32Encode(Buffer.from('12345678901234567890'));
    assert.equal(totp.codeAt(secret, 59 * 1000), '287082');
    assert.equal(totp.codeAt(secret, 1111111109 * 1000), '081804');
    assert.equal(totp.codeAt(secret, 2000000000 * 1000), '279037');
  });

  test('a Super Admin must set it up before a session is given; each code works once; recovery codes work once', async () => {
    const a = await admin('super_admin', { mfa: false, signIn: false });
    assert.equal(codeOf(await req(a, 'POST', '/session', { password: PASSWORD })), 'MFA_SETUP_REQUIRED');
    assert.equal(codeOf(await req(a, 'POST', '/mfa/setup', { password: 'wrong' })), 'PASSWORD_INCORRECT');
    const setup = ok(await req(a, 'POST', '/mfa/setup', { password: PASSWORD }));
    assert.match(setup.otpauthUrl, /^otpauth:\/\/totp\//);
    const stored = await AdminMember.scope('withSecrets').findByPk(a.member.id);
    assert.ok(!stored.totpSecret.includes(setup.secret), 'the secret is stored encrypted');
    assert.equal(codeOf(await req(a, 'POST', '/mfa/enable', { password: PASSWORD, code: '000000' === totp.codeAt(setup.secret) ? '111111' : '000000' })), 'MFA_CODE_INCORRECT');
    const now = totp.codeAt(setup.secret);
    const enabled = ok(await req(a, 'POST', '/mfa/enable', { password: PASSWORD, code: now }));
    assert.equal(enabled.recoveryCodes.length, 10);
    assert.deepEqual(mails.map((m) => m.kind), ['security']);
    ok(await req(a, 'DELETE', '/session', undefined, enabled.token));

    assert.equal(codeOf(await req(a, 'POST', '/session', { password: PASSWORD })), 'MFA_CODE_REQUIRED');
    assert.equal(codeOf(await req(a, 'POST', '/session', { password: PASSWORD, code: now })), 'MFA_CODE_INCORRECT', 'the code just used cannot be used again');
    ok(await req(a, 'POST', '/session', { password: PASSWORD, code: totp.codeAt(setup.secret, Date.now() + 30000) }));
    const [recovery] = enabled.recoveryCodes;
    ok(await req(a, 'POST', '/session', { password: PASSWORD, recoveryCode: recovery.toLowerCase() }));
    assert.equal(codeOf(await req(a, 'POST', '/session', { password: PASSWORD, recoveryCode: recovery })), 'MFA_CODE_INCORRECT');
    assert.equal(codeOf(await req(a, 'POST', '/mfa/setup', { password: PASSWORD })), 'MFA_ALREADY_ENABLED', 'a password alone cannot replace the authenticator');
  });

  test('a role without the requirement signs in with the password; guessing is limited', async () => {
    const a = await admin('operations_admin');
    assert.equal(ok(await req(a, 'GET', '/me')).admin.mfaRequired, false);
    const statuses = [];
    for (let i = 0; i < 11; i += 1) statuses.push((await req(a, 'POST', '/session', { password: 'wrong' })).status);
    assert.deepEqual(statuses, [...Array(10).fill(403), 429]);
    assert.equal(await AdminAuditLog.count({ where: { action: 'admin.signin_failed', targetUserId: a.id } }), 10);
  });
});

describe('an admin session ends', () => {
  const works = async (a) => (await req(a, 'GET', '/audit-log')).status === 200;
  test('after 30 idle minutes, after 8 hours, on sign-out, and when the password changes', async () => {
    const idle = await admin('admin');
    assert.ok(await works(idle));
    await AdminSession.update({ lastSeenAt: new Date(Date.now() - 31 * 60000) }, { where: { userId: idle.id } });
    assert.equal(await works(idle), false);
    const old = await admin('admin');
    await AdminSession.update({ expiresAt: new Date(Date.now() - 1000) }, { where: { userId: old.id } });
    assert.equal(await works(old), false);
    const out = await admin('admin');
    ok(await req(out, 'DELETE', '/session'));
    assert.equal(await works(out), false);
    const changed = await admin('admin');
    await h.sequelize.query('UPDATE users SET password_hash = ? WHERE id = ?', { replacements: [await hashPassword('another password'), changed.id] });
    assert.equal(await works(changed), false);
  });

  test('it belongs to one person', async () => {
    const a = await admin('admin'); const b = await admin('admin');
    assert.equal((await req(b, 'GET', '/audit-log', undefined, a.session)).status, 403);
  });

  test('suspension, a role change and removal take effect on the next request', async () => {
    const boss = await admin('super_admin');
    const a = await admin('admin');
    ok(await req(boss, 'PATCH', `/members/${a.member.id}`, change({ status: 'suspended' })));
    assert.equal(codeOf(await req(a, 'GET', '/audit-log')), 'FORBIDDEN');
    assert.equal(ok(await req(a, 'GET', '/me')).admin, null);
    ok(await req(boss, 'PATCH', `/members/${a.member.id}`, change({ status: 'active' })));
    assert.equal(codeOf(await req(a, 'GET', '/audit-log')), 'ADMIN_SESSION_REQUIRED');
    ok(await req(boss, 'PATCH', `/members/${a.member.id}`, change({ role: 'finance_admin' })));
    assert.equal(codeOf(await req(a, 'POST', '/session', { password: PASSWORD })), 'MFA_SETUP_REQUIRED', 'the new role needs two-factor');
  });
});

describe('invitations', () => {

  test('only the hash is stored, the link works once, and only for the invited address', async () => {
    const boss = await admin('super_admin');
    const invitee = await person(); const stranger = await person();
    const token = await invite(boss, (await emailOf(invitee)).toUpperCase(), 'support_admin');
    assert.equal((await AdminInvitation.findAll({ where: { tokenHash: token } })).length, 0);
    const preview = ok(await api.call('POST', '/admin/invitations/preview', { body: { token } })).invitation;
    assert.deepEqual([preview.state, preview.roleLabel], ['pending', 'Support Admin']);
    assert.ok(!preview.emailHint.includes((await emailOf(invitee)).split('@')[0]));
    assert.equal(codeOf(await req(stranger, 'POST', '/invitations/accept', { token })), 'INVITATION_WRONG_ACCOUNT');
    assert.equal(ok(await req(invitee, 'POST', '/invitations/accept', { token })).role, 'support_admin');
    assert.equal(codeOf(await req(invitee, 'POST', '/invitations/accept', { token })), 'INVITATION_CLOSED');
    assert.equal(ok(await req(invitee, 'GET', '/me')).admin.role, 'support_admin');
  });

  test('an unverified account cannot accept; expired, cancelled and replaced links do not work', async () => {
    const boss = await admin('super_admin');
    const unverified = await person({ is_email_verified: 0 });
    const t1 = await invite(boss, await emailOf(unverified));
    assert.equal(codeOf(await req(unverified, 'POST', '/invitations/accept', { token: t1 })), 'EMAIL_NOT_VERIFIED');

    const invitee = await person(); const address = await emailOf(invitee);
    const replaced = await invite(boss, address);
    const current = await invite(boss, address);
    assert.equal(codeOf(await req(invitee, 'POST', '/invitations/accept', { token: replaced })), 'INVITATION_CLOSED');
    await AdminInvitation.update({ expiresAt: new Date(Date.now() - 1000) }, { where: { email: address, revokedAt: null } });
    assert.equal(codeOf(await req(invitee, 'POST', '/invitations/accept', { token: current })), 'INVITATION_CLOSED');
    const cancelled = await invite(boss, address);
    const { id } = await AdminInvitation.findOne({ where: { email: address, revokedAt: null }, order: [['id', 'DESC']] });
    ok(await req(boss, 'POST', `/invitations/${id}/revoke`, change()));
    assert.equal(codeOf(await req(invitee, 'POST', '/invitations/accept', { token: cancelled })), 'INVITATION_CLOSED');
  });

  test('a link stops working if whoever sent it is no longer a Super Admin', async () => {
    const boss = await admin('super_admin'); const second = await admin('super_admin');
    const invitee = await person();
    const token = await invite(second, await emailOf(invitee), 'super_admin');
    ok(await req(boss, 'PATCH', `/members/${second.member.id}`, change({ role: 'analyst' })));
    assert.equal(codeOf(await req(invitee, 'POST', '/invitations/accept', { token })), 'INVITATION_CLOSED');
  });

  test('inviting needs the password and a reason, and an existing administrator is not invited again', async () => {
    const boss = await admin('super_admin'); const a = await admin('admin');
    const body = { email: 'new@example.test', role: 'admin' };
    assert.equal((await req(boss, 'POST', '/invitations', { ...body, password: PASSWORD })).status, 422);
    assert.equal(codeOf(await req(boss, 'POST', '/invitations', { ...body, reason: 'because', password: 'wrong' })), 'PASSWORD_INCORRECT');
    assert.equal(codeOf(await req(boss, 'POST', '/invitations', change({ email: a.email, role: 'admin' }))), 'ALREADY_ADMIN');
    assert.equal((await req(boss, 'POST', '/invitations', change({ ...body, role: 'owner' }))).status, 422);
  });

  test('the email carries a link to the accept page', async () => {
    email.sendAdminInvitationEmail = originals.invite;
    const log = console.log; let out = '';
    console.log = (...a) => { out += `${a.join(' ')}\n`; };
    try { await originals.invite({ to: 'x@example.test', inviterName: 'Boss', roleLabel: 'Analyst', rawToken: 'f'.repeat(64) }); } finally { console.log = log; }
    assert.match(out, /http:\/\/localhost:3000\/admin\/accept\?token=f{64}/);
  });
});

describe('the primary owner', () => {
  const ownerAndRival = async () => {
    await wipe();
    const owner = await admin('super_admin'); const rival = await admin('super_admin');
    await team.setOwner(owner.email, 'first installation');
    return { owner, rival };
  };
  const still = async (owner) => { const x = await AdminMember.findByPk(owner.member.id); assert.deepEqual([x.role, x.status, x.isPrimaryOwner], ['super_admin', 'active', true]); };

  test('the first Super Admin is the owner', async () => {
    await wipe();
    const first = await person();
    await team.bootstrap(await emailOf(first));
    assert.equal((await AdminMember.findOne({ where: { userId: first.id } })).isPrimaryOwner, true);
  });

  test('another Super Admin cannot demote, suspend, remove, reset or lock out the owner, and everything else still works', async () => {
    const { owner, rival } = await ownerAndRival();
    for (const body of [{ role: 'admin' }, { status: 'suspended' }, { status: 'removed' }, { role: 'analyst', status: 'removed' }]) {
      assert.equal(codeOf(await req(rival, 'PATCH', `/members/${owner.member.id}`, change(body))), 'PRIMARY_OWNER', JSON.stringify(body));
    }
    assert.equal(codeOf(await req(rival, 'POST', `/members/${owner.member.id}/reset-mfa`, change())), 'PRIMARY_OWNER');
    for (const withBusinesses of [false, true]) assert.equal(codeOf(await req(rival, 'POST', `/customers/users/${owner.id}/suspend`, change({ withBusinesses }))), 'PRIMARY_OWNER');
    await still(owner);
    ok(await req(owner, 'GET', '/members')); // and their session was not touched
    const list = ok(await req(rival, 'GET', '/members')).members;
    assert.deepEqual(list.filter((x) => x.primaryOwner).map((x) => x.userId), [owner.id]);
    assert.equal(codeOf(await req(owner, 'PATCH', `/members/${owner.member.id}`, change({ role: 'admin' }))), 'OWN_ACCESS');
    ok(await req(owner, 'PATCH', `/members/${rival.member.id}`, change({ role: 'admin' }))); // the owner can change the others
  });

  test('no route can name an owner, and the record itself refuses what a route might forget', async () => {
    const { owner, rival } = await ownerAndRival();
    const a = await admin('admin');
    ok(await req(rival, 'PATCH', `/members/${a.member.id}`, change({ role: 'analyst', isPrimaryOwner: true, primaryOwner: true })));
    assert.equal(await AdminMember.count({ where: { isPrimaryOwner: true } }), 1);
    const row = () => AdminMember.findByPk(owner.member.id);
    for (const values of [{ role: 'admin' }, { status: 'removed' }, { isPrimaryOwner: null }, { isPrimaryOwner: false }]) await assert.rejects(async () => (await row()).update(values), /primary owner/, JSON.stringify(values));
    await assert.rejects(async () => (await row()).destroy(), /primary owner/);
    await assert.rejects(() => AdminMember.update({ status: 'removed' }, { where: { id: owner.member.id } }), /one at a time/);
    await assert.rejects(() => AdminMember.destroy({ where: { id: owner.member.id } }), /not deleted/);
    await assert.rejects(async () => (await AdminMember.findByPk(rival.member.id)).update({ isPrimaryOwner: true }), { name: 'SequelizeUniqueConstraintError' });
    await still(owner);
  });

  test('on the server an owner is named only when there is none, and only from the active Super Admins', async () => {
    await wipe();
    const boss = await admin('super_admin'); const a = await admin('admin');
    assert.equal(await team.hasOwner(), false);
    await assert.rejects(() => team.setOwner(boss.email, ''), /reason/);
    await assert.rejects(() => team.setOwner(a.email, 'why'), /not an active Super Admin/);
    await team.setOwner(boss.email, 'why');
    const second = await admin('super_admin');
    await assert.rejects(() => team.setOwner(second.email, 'why'), /already/);
    assert.equal(await AdminAuditLog.count({ where: { action: 'admin.owner_set', targetUserId: boss.id } }), 1);
    await team.resetMfaFromServer(boss.email, 'lost phone'); // the owner can still be helped from the server
  });

  test('an installation that already has administrators: the first Super Admin becomes the owner, or nobody is guessed', async () => {
    const { Sequelize, sequelize } = h.models;
    const migration = require('../../src/db/migrations/20260101000185-primary-owner');
    const q = sequelize.getQueryInterface();
    const later = require('../../src/db/migrations/20260101000187-admin-integrity'); // undone first, as a real undo does
    const upgrade = async (firstRole) => {
      await wipe();
      const first = await admin(firstRole); await admin('super_admin');
      await sequelize.query('DELETE FROM admin_audit_log');
      await AdminAuditLog.create({ actorLabel: 'server:cli', action: 'admin.bootstrapped', entityType: 'admin_member', entityId: '1', targetUserId: first.id });
      await later.down(q); await migration.down(q); await migration.up(q, Sequelize); await later.up(q, Sequelize); await migration.up(q, Sequelize); // and running it twice changes nothing
      return [first.id, (await AdminMember.findAll({ where: { isPrimaryOwner: true } })).map((x) => x.userId)];
    };
    const [id, owners] = await upgrade('super_admin');
    assert.deepEqual(owners, [id]);
    assert.deepEqual((await upgrade('admin'))[1], [], 'already demoted: that is for a person to decide');
  });
});

describe('an account without a password', () => {
  test('cannot use up an invitation, is told what to do, and can accept after setting one', async () => {
    await wipe();
    const boss = await admin('super_admin');
    const outside = await person({ password_hash: null, auth_provider: 'google' });
    const token = await invite(boss, await emailOf(outside), 'analyst');
    const refused = await req(outside, 'POST', '/invitations/accept', { token });
    assert.deepEqual([refused.status, codeOf(refused)], [403, 'PASSWORD_NOT_SET']); assert.match(refused.json.error.message, /Forgot password/);
    assert.equal(await AdminMember.count({ where: { userId: outside.id } }), 0);

    // "Forgot password" works for such an account, and then everything does
    const auth = require('../../src/services/auth.service'); const sent = email.sendPasswordResetEmail; let link;
    email.sendPasswordResetEmail = async (u, raw) => { link = raw; };
    try { await auth.forgotPassword(await emailOf(outside)); await auth.resetPassword(link, PASSWORD); } finally { email.sendPasswordResetEmail = sent; }
    ok(await req(outside, 'POST', '/invitations/accept', { token }));
    ok(await req(outside, 'POST', '/session', { password: PASSWORD }));
  });

  test('an administrator from before this rule is told the same instead of "wrong password"', async () => {
    const a = await admin('analyst');
    await User.update({ passwordHash: null }, { where: { id: a.id } });
    assert.equal(codeOf(await req(a, 'POST', '/session', { password: PASSWORD })), 'PASSWORD_NOT_SET');
  });
});

describe('managing administrators', () => {
  test('nobody changes their own access, and there is always a Super Admin', async () => {
    await wipe();
    const one = await admin('super_admin'); const two = await admin('super_admin');
    assert.equal(codeOf(await req(one, 'PATCH', `/members/${one.member.id}`, change({ role: 'admin' }))), 'OWN_ACCESS');
    const both = await Promise.all([
      req(one, 'PATCH', `/members/${two.member.id}`, change({ status: 'removed' })),
      req(two, 'PATCH', `/members/${one.member.id}`, change({ status: 'removed' })),
    ]);
    assert.equal(both.filter((r) => r.status === 200).length, 1, both.map((r) => JSON.stringify(r.json)).join(' '));
    assert.equal(await AdminMember.count({ where: { role: 'super_admin', status: 'active' } }), 1);
  });

  test('two-factor reset: from the panel for others, only from the server for a Super Admin', async () => {
    const boss = await admin('super_admin'); const second = await admin('super_admin'); const money = await admin('finance_admin');
    assert.equal(codeOf(await req(boss, 'POST', `/members/${second.member.id}/reset-mfa`, change())), 'SERVER_COMMAND_ONLY');
    ok(await req(boss, 'POST', `/members/${money.member.id}/reset-mfa`, change()));
    assert.equal(codeOf(await req(money, 'GET', '/me', undefined)), null);
    assert.equal(codeOf(await req(money, 'POST', '/session', { password: PASSWORD })), 'MFA_SETUP_REQUIRED');
    await assert.rejects(() => team.resetMfaFromServer(second.email, ''), /reason/);
    await team.resetMfaFromServer(second.email, 'lost phone');
    assert.equal((await req(second, 'GET', '/members')).status, 403, 'open sessions are closed');
    assert.equal(codeOf(await req(second, 'POST', '/session', { password: PASSWORD })), 'MFA_SETUP_REQUIRED');
  });

  test('removing someone clears their authenticator and closes their invitations', async () => {
    const boss = await admin('super_admin'); const a = await admin('finance_admin');
    ok(await req(boss, 'PATCH', `/members/${a.member.id}`, change({ status: 'removed' })));
    const row = await AdminMember.scope('withSecrets').findByPk(a.member.id);
    assert.deepEqual([row.status, row.totpSecret, row.totpEnabledAt], ['removed', null, null]);
    assert.equal(codeOf(await req(boss, 'PATCH', `/members/${a.member.id}`, change({ status: 'active' }))), 'MEMBER_REMOVED');
  });

  test('the audit log records who, what, before, after and why, holds no secrets, and cannot be changed through the API', async () => {
    const boss = await admin('super_admin'); const a = await admin('admin');
    const invitee = await person();
    ok(await req(boss, 'POST', '/invitations', change({ email: await emailOf(invitee), role: 'analyst' })));
    const token = mails.at(-1).rawToken;
    ok(await req(boss, 'PATCH', `/members/${a.member.id}`, change({ role: 'analyst', reason: 'moved to reporting' })));
    const { entries } = ok(await req(boss, 'GET', '/audit-log?limit=100'));
    const changed = entries.find((e) => e.action === 'admin.member_changed' && e.targetUserId === a.id);
    assert.deepEqual([changed.actor, changed.role, changed.previous, changed.next, changed.reason], [boss.email, 'super_admin', { role: 'admin', status: 'active' }, { role: 'analyst', status: 'active' }, 'moved to reporting']);
    assert.ok(changed.ip && changed.at);
    const everything = JSON.stringify((await AdminAuditLog.findAll({ raw: true })));
    for (const secret of [PASSWORD, boss.secret, boss.session, token]) assert.ok(!everything.includes(secret));
    const paged = ok(await req(boss, 'GET', '/audit-log?limit=2'));
    assert.equal(paged.entries.length, 2);
    assert.ok(ok(await req(boss, 'GET', `/audit-log?limit=2&before=${paged.nextBefore}`)).entries[0].id < paged.nextBefore);
    for (const method of ['PUT', 'PATCH', 'DELETE']) assert.equal((await req(boss, method, `/audit-log/${changed.id}`, change())).status, 404);
  });
});
