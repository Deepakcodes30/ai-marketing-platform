import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const store = {};
globalThis.window = { localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } } };

const a = await import('../src/utils/admin.js');
const t = await import('../src/utils/team.js');
const u = await import('../src/utils/usage.js');
const slice = await import('../src/store/slices/adminSlice.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');

describe('which sections a role is shown', () => {
  const keys = (p) => a.visibleSections(p).map((s) => s.key);
  test('the six sections plus Administrators', () => {
    assert.deepEqual(a.ADMIN_SECTIONS.map((s) => s.label), ['Overview', 'Subscription & Pricing', 'Credit Management', 'AI Provider & Cost', 'Users & Businesses', 'Transactions & Audit Logs', 'Administrators']);
  });
  test('by permission', () => {
    assert.deepEqual(keys([]), ['overview']);
    assert.deepEqual(keys(['customers.view', 'credits.view', 'credits.adjust']), ['overview', 'credits', 'customers']);
    assert.deepEqual(keys(['audit.view']), ['overview', 'transactions']);
    assert.ok(!keys(['pricing.view', 'transactions.view']).includes('administrators'));
    assert.ok(keys(['admins.manage']).includes('administrators'));
  });
  test('every section has a page, and the pages still to be built say their phase', () => {
    const pages = readdirSync(join(SRC, 'pages', 'admin'));
    for (const s of a.ADMIN_SECTIONS) {
      const file = s.key === 'overview' ? 'index.js' : `${s.key}.js`;
      assert.ok(pages.includes(file), file);
      const source = read(`pages/admin/${file}`);
      assert.ok(source.includes(`section="${s.key}"`), `${file} is wrapped in the shell for its own section`);
      assert.equal(source.includes('ComingLater'), !!s.phase, file);
      if (s.phase) assert.ok(s.will.length > 20);
    }
  });
});

describe('words in the audit log', () => {
  test('actions', () => { assert.equal(a.actionLabel('admin.invited'), 'Invited an administrator'); assert.equal(a.actionLabel('plan_version.published'), 'plan version published'); });
  test('only what changed is shown', () => {
    assert.deepEqual(a.describeChange({ role: 'admin', status: 'active' }, { role: 'finance_admin', status: 'active' }), ['role: admin → finance admin']);
    assert.deepEqual(a.describeChange(null, { role: 'analyst' }), ['role: analyst']);
    assert.deepEqual(a.describeChange(null, null), []);
  });
});

describe('coming back after sign-in', () => {
  const token = 'a'.repeat(64);
  test('only paths inside the panel are remembered', () => {
    for (const p of ['/admin', '/admin/administrators', `/admin/accept?token=${token}`]) assert.equal(a.isAdminPath(p), true, p);
    for (const p of ['https://evil.test/admin', '//evil.test', '/admin/../dashboard', '/administrator', '/dashboard', '/admin?next=x', '']) assert.equal(a.isAdminPath(p), false, p);
  });
  test('used by sign-in, after a waiting team invitation', () => {
    assert.equal(t.afterLoginPath(), '/dashboard');
    a.rememberAdminDestination('/admin/pricing'); assert.equal(t.afterLoginPath(), '/admin/pricing');
    t.rememberInvite('abc'); assert.equal(t.afterLoginPath(), '/accept-invite?token=abc'); t.forgetInvite();
    a.forgetAdminDestination(); assert.equal(t.afterLoginPath(), '/dashboard');
    a.rememberAdminDestination('https://evil.test'); assert.equal(t.afterLoginPath(), '/dashboard');
    store.adminDestination = JSON.stringify({ path: '/admin', at: Date.now() - 25 * 3600000 }); assert.equal(t.afterLoginPath(), '/dashboard', 'forgotten after a day');
    store.adminDestination = 'not json'; assert.equal(t.afterLoginPath(), '/dashboard');
  });
});

describe('the admin session', () => {
  const reduce = slice.default;
  test('held in memory only and dropped on sign-out', () => {
    const open = reduce(undefined, slice.setAdminSession({ token: 'abc', recoveryCodes: ['x'] }));
    assert.deepEqual(open, { token: 'abc' });
    assert.deepEqual(reduce(open, { type: 'auth/logout' }), { token: null });
    assert.deepEqual(reduce(open, slice.clearAdminSession()), { token: null });
    assert.ok(!/localStorage|sessionStorage/.test(read('store/slices/adminSlice.js')));
  });
  test('it is sent only with admin requests, and every admin endpoint is named so it is', () => {
    const base = read('store/api/baseApi.js');
    assert.match(base, /X-Admin-Session/); assert.match(base, /\^admin\[A-Z\]/); assert.match(base, /ADMIN_SESSION_REQUIRED/);
    const names = [...read('store/api/adminApi.js').matchAll(/^\s{4}(\w+): builder\./gm)].map((m) => m[1]);
    assert.ok(names.length >= 12); for (const n of names) assert.match(n, /^admin[A-Z]/);
    assert.match(read('store/store.js'), /admin: adminReducer/);
  });
  test('the Admin panel is not recorded in workspace usage', () => {
    assert.equal(u.sanitizeEvent({ kind: 'route', name: '/admin' }), null); assert.equal(u.sanitizeEvent({ kind: 'route', name: '/admin/administrators' }), null);
    assert.equal(u.sanitizeEvent({ kind: 'action', name: 'adminSignIn', status: 'ok' }), null);
    assert.ok(u.sanitizeEvent({ kind: 'action', name: 'administerNothing', status: 'ok' }));
  });
});

describe('the screens', () => {
  test('nothing is shown before the server has confirmed who this is', () => {
    const s = read('components/admin/AdminShell.js');
    for (const k of ['useAdminMeQuery', 'admin-denied', 'AdminMfaSetup', 'AdminSignIn', 'admin-no-permission', 'rememberAdminDestination', 'children(admin)']) assert.ok(s.includes(k), k);
  });
  test('two-factor setup shows a QR code, the key, and recovery codes', () => {
    const s = read('components/admin/AdminSignIn.js');
    for (const k of ['QRCode.toDataURL', 'mfa-secret', 'recovery-codes', 'recoveryCode', 'autoComplete="one-time-code"']) assert.ok(s.includes(k), k);
  });
  test('changes to administrators ask for a reason and the password', () => {
    const s = read('pages/admin/administrators.js');
    assert.equal((s.match(/<Confirm /g) || []).length, 3);
    for (const k of ['change-preview', 'useAdminInviteMutation', 'useAdminUpdateMemberMutation', 'useAdminResetMfaMutation', 'useAdminRevokeInvitationMutation']) assert.ok(s.includes(k), k);
    assert.match(read('pages/admin/accept.js'), /INVITATION_WRONG_ACCOUNT/);
    assert.match(read('pages/admin/transactions.js'), /audit\.view/);
  });
});
