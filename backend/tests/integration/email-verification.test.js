const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { hashPassword } = require('../../src/utils/password.util');
const { hashToken } = require('../../src/utils/generateToken.util');

const PASSWORD = 'Correct1Horse';
let srv; let logs; let realLog;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });
beforeEach(() => { logs = []; realLog = console.log; console.log = (...a) => logs.push(a.join(' ')); });
afterEach(() => { console.log = realLog; });

const login = (email, password = PASSWORD) => srv.call('POST', '/auth/login', { body: { email, password } });
const makeAccount = async ({ verified }) => {
  const email = `v-${h.unique()}@example.com`;
  const u = await h.makeUser({ email, password_hash: await hashPassword(PASSWORD), is_email_verified: verified ? 1 : 0 });
  return { ...u, email };
};
const dbUser = async (id) => (await h.sequelize.query('SELECT is_email_verified v, last_login_at l, email_verification_token_hash t FROM users WHERE id = ?', { replacements: [id], type: 'SELECT' }))[0];
const tokenFromMail = () => { const m = logs.join('\n').match(/token=([0-9a-f]+)/); return m && m[1]; };

describe('login', () => {
  test('a verified account logs in', async () => {
    const a = await makeAccount({ verified: true });
    const r = await login(a.email);
    assert.equal(r.status, 200);
    assert.ok(r.json.data.accessToken);
  });
  test('an unverified account with the right password is refused with a specific, actionable error and gets no session', async () => {
    const a = await makeAccount({ verified: false });
    const r = await login(a.email);
    assert.equal(r.status, 403);
    assert.equal(r.json.error.code, 'EMAIL_NOT_VERIFIED');
    assert.match(r.json.error.message, /verify your email/i);
    assert.equal(r.json.data, null);
    assert.equal(r.cookies.length, 0, 'no refresh cookie');
    assert.ok(!r.text.includes('accessToken'));
    assert.equal((await dbUser(a.id)).l, null, 'no login recorded');
  });
  test('the verification state is not revealed to anyone without the password', async () => {
    const unverified = await makeAccount({ verified: false });
    const wrong = await login(unverified.email, 'Wrong1Password');
    const unknown = await login('nobody@example.com', 'Wrong1Password');
    assert.equal(wrong.status, 401); assert.equal(unknown.status, 401);
    assert.deepEqual(wrong.json.error, unknown.json.error, 'indistinguishable from an account that does not exist');
  });
  test('the unverified refusal is also given for an account that has only a verification token pending (not just a fresh signup)', async () => {
    const a = await makeAccount({ verified: false });
    await h.sequelize.query('UPDATE users SET email_verification_token_hash = ?, email_verification_expires_at = DATE_ADD(NOW(), INTERVAL 1 HOUR) WHERE id = ?', { replacements: [hashToken('x'), a.id] });
    assert.equal((await login(a.email)).json.error.code, 'EMAIL_NOT_VERIFIED');
  });
});

describe('the whole journey', () => {
  test('sign up (unverified) -> cannot log in -> verify with the emailed link -> can log in', async () => {
    const email = `j-${h.unique()}@example.com`;
    const su = await srv.call('POST', '/auth/signup', { body: { name: 'Journey Person', email, password: PASSWORD } });
    assert.equal(su.status, 201, su.text);
    assert.ok(!su.text.includes('accessToken'), 'signup issues no tokens');
    assert.equal(su.cookies.length, 0);
    assert.equal((await login(email)).json.error.code, 'EMAIL_NOT_VERIFIED');
    const token = tokenFromMail();
    assert.ok(token, 'the verification link was sent');
    assert.equal((await srv.call('POST', '/auth/verify-email', { body: { token } })).status, 200);
    assert.equal((await login(email)).status, 200);
    assert.equal((await srv.call('POST', '/auth/verify-email', { body: { token } })).status, 400, 'a link works once');
  });
  test('a signup cannot mark itself verified', async () => {
    const email = `m-${h.unique()}@example.com`;
    await srv.call('POST', '/auth/signup', { body: { name: 'Mass Assign', email, password: PASSWORD, isEmailVerified: true, is_email_verified: true } });
    const [row] = await h.sequelize.query('SELECT is_email_verified v FROM users WHERE email = ?', { replacements: [email], type: 'SELECT' });
    assert.equal(row.v, 0);
    assert.equal((await login(email)).status, 403);
  });
  test('an expired or made-up verification link verifies nothing', async () => {
    const a = await makeAccount({ verified: false });
    await h.sequelize.query(// SQL's own clock: a JS Date in a raw query is formatted in the machine's time zone, which is not the database's
    'UPDATE users SET email_verification_token_hash = ?, email_verification_expires_at = DATE_SUB(NOW(), INTERVAL 1 HOUR) WHERE id = ?', { replacements: [hashToken('expiredtoken'), a.id] });
    assert.equal((await srv.call('POST', '/auth/verify-email', { body: { token: 'expiredtoken' } })).status, 400);
    assert.equal((await srv.call('POST', '/auth/verify-email', { body: { token: 'neverissued' } })).status, 400);
    assert.equal((await dbUser(a.id)).v, 0);
  });
  test('resending issues a fresh link for an unverified account and says the same thing for any email', async () => {
    const a = await makeAccount({ verified: false });
    await h.sequelize.query('UPDATE users SET email_verification_token_hash = ? WHERE id = ?', { replacements: [hashToken('old'), a.id] });
    const known = await srv.call('POST', '/auth/resend-verification', { body: { email: a.email } });
    const unknown = await srv.call('POST', '/auth/resend-verification', { body: { email: 'nobody@example.com' } });
    assert.equal(known.status, unknown.status);
    assert.deepEqual(known.json, unknown.json);
    assert.notEqual((await dbUser(a.id)).t, hashToken('old'));
    const token = tokenFromMail();
    assert.equal((await srv.call('POST', '/auth/verify-email', { body: { token } })).status, 200);
  });
});

describe('sessions that existed before verification became mandatory', () => {
  test('an access token of an unverified account is refused by the API at once', async () => {
    const a = await makeAccount({ verified: false });
    const r = await srv.call('GET', '/users/me', { token: a.token });
    assert.equal(r.status, 403);
    assert.equal(r.json.error.code, 'EMAIL_NOT_VERIFIED');
  });
  test('the same token works once the account is verified', async () => {
    const a = await makeAccount({ verified: true });
    assert.equal((await srv.call('GET', '/users/me', { token: a.token })).status, 200);
  });
  test('refreshing an unverified account\'s session is refused and revokes all of its sessions', async () => {
    const a = await makeAccount({ verified: true });
    const l = await login(a.email);
    const cookie = l.cookies.find((c) => c.startsWith('refreshToken=')).split(';')[0];
    await h.sequelize.query('UPDATE users SET is_email_verified = 0 WHERE id = ?', { replacements: [a.id] });
    const r = await srv.call('POST', '/auth/refresh-token', { headers: { Cookie: cookie } });
    assert.equal(r.status, 403);
    assert.equal(r.json.error.code, 'EMAIL_NOT_VERIFIED');
    await h.sequelize.query('UPDATE users SET is_email_verified = 1 WHERE id = ?', { replacements: [a.id] });
    assert.equal((await srv.call('POST', '/auth/refresh-token', { headers: { Cookie: cookie } })).status, 401, 'the old refresh token no longer works even after verifying');
  });
});

describe('password reset', () => {
  test('using a reset link proves the mailbox, so it also verifies the account', async () => {
    const a = await makeAccount({ verified: false });
    await srv.call('POST', '/auth/forgot-password', { body: { email: a.email } });
    const token = tokenFromMail();
    assert.ok(token);
    assert.equal((await srv.call('POST', '/auth/reset-password', { body: { token, newPassword: 'Brand9NewPass' } })).status, 200);
    assert.equal((await dbUser(a.id)).v, 1);
    assert.equal((await login(a.email, 'Brand9NewPass')).status, 200);
  });
  test('a failed reset (bad token) leaves the account unverified', async () => {
    const a = await makeAccount({ verified: false });
    await srv.call('POST', '/auth/reset-password', { body: { token: 'nope', newPassword: 'Brand9NewPass' } });
    assert.equal((await dbUser(a.id)).v, 0);
  });
});
