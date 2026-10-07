const h = require('../helpers/db');
const { start } = require('../helpers/http');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const env = require('../../src/config/env');
const { encrypt, decrypt } = require('../../src/utils/tokenEncryption.util');
const tokens = require('../../src/services/token.service');
const { hashPassword, comparePassword } = require('../../src/utils/password.util');
const { signAccessToken, signRefreshToken, verifyAccessToken } = require('../../src/utils/jwt.util');
const { signAssetAccess, verifyAssetAccess } = require('../../src/utils/assetSigning.util');

after(() => h.sequelize.close());

describe('stored credentials are encrypted (AES-256-GCM)', () => {
  test('round trip, including unicode and long values', () => {
    for (const v of ['EAAB-token', 'ünïcödé 🔑', 'x'.repeat(5000), '']) assert.equal(decrypt(encrypt(v)), v);
  });
  test('the same secret never encrypts to the same text (random IV)', () => assert.notEqual(encrypt('same'), encrypt('same')));
  test('the plaintext does not appear in what is stored', () => assert.ok(!encrypt('super-secret-token-value').includes('super-secret')));
  test('a changed ciphertext, tag or IV is refused, never returned as garbage', () => {
    const [iv, tag, ct] = encrypt('secret').split(':');
    const flip = (hex) => (hex[0] === 'a' ? 'b' : 'a') + hex.slice(1);
    for (const bad of [`${iv}:${tag}:${flip(ct)}`, `${iv}:${flip(tag)}:${ct}`, `${flip(iv)}:${tag}:${ct}`]) assert.throws(() => decrypt(bad));
  });
  test('truncated or junk input is refused', () => { for (const bad of ['', 'abc', 'a:b', 'zz:zz:zz']) assert.throws(() => decrypt(bad)); });
  test('a different key cannot decrypt', () => {
    const stored = encrypt('secret');
    const orig = env.encryptionKey;
    env.encryptionKey = crypto.randomBytes(32).toString('hex');
    try { assert.throws(() => decrypt(stored)); } finally { env.encryptionKey = orig; }
  });
  test('a missing or short key refuses to encrypt rather than using a weak one', () => {
    const orig = env.encryptionKey;
    try { for (const bad of [undefined, '', 'short', 'g'.repeat(64).slice(0, 63)]) { env.encryptionKey = bad; assert.throws(() => encrypt('x')); } } finally { env.encryptionKey = orig; }
  });
});

describe('stored tokens in the database', () => {
  test('connected-account tokens are stored encrypted, never as plaintext', async () => {
    const ws = await h.makeWorkspace();
    const b = await h.makeMetaBasics(ws.org, ws.owner.id);
    const [r] = await h.sequelize.query('SELECT access_token t FROM meta_ad_accounts WHERE id = ?', { replacements: [b.acct] });
    assert.notEqual(r[0].t, 'meta-token');
    assert.equal(decrypt(r[0].t), 'meta-token');
  });
  test('refresh tokens are stored only as a hash', async () => {
    const u = await h.makeUser();
    const { refreshToken } = await tokens.issueTokenPair({ id: u.id });
    const [rows] = await h.sequelize.query('SELECT token_hash t FROM refresh_tokens WHERE user_id = ?', { replacements: [u.id] });
    assert.equal(rows.length, 1);
    assert.ok(!rows[0].t.includes(refreshToken));
    assert.equal(rows[0].t, tokens.hashRefreshToken(refreshToken));
  });
});

describe('access and refresh tokens', () => {
  test('an access token verifies and carries the user id', () => assert.equal(verifyAccessToken(signAccessToken({ sub: 5 })).sub, 5));
  test('a refresh token is NOT accepted as an access token (different secrets)', () => assert.throws(() => verifyAccessToken(signRefreshToken({ sub: 5 }))));
  test('an access token is not accepted as a refresh token', async () => {
    const u = await h.makeUser();
    await assert.rejects(() => tokens.rotateRefreshToken(signAccessToken({ sub: u.id })));
  });
  test('an expired token is refused', () => assert.throws(() => verifyAccessToken(jwt.sign({ sub: 1 }, env.jwt.accessSecret, { expiresIn: -10 }))));
  test('a token signed with another secret is refused', () => assert.throws(() => verifyAccessToken(jwt.sign({ sub: 1 }, 'other-secret'))));
  test('alg "none" tokens are refused', () => {
    const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    assert.throws(() => verifyAccessToken(`${b({ alg: 'none', typ: 'JWT' })}.${b({ sub: 1 })}.`));
  });
  test('the secrets are not the weak defaults', () => { assert.ok(env.jwt.accessSecret.length >= 16); assert.notEqual(env.jwt.accessSecret, env.jwt.refreshSecret); });
});

describe('refresh-token rotation', () => {
  test('two tokens issued in the same second are different (so a rotated-out token can never match its replacement)', () => {
    assert.notEqual(signRefreshToken({ sub: 1 }), signRefreshToken({ sub: 1 }));
  });
  test('a refresh token works once: the second use is refused', async () => {
    const u = await h.makeUser();
    const { refreshToken } = await tokens.issueTokenPair({ id: u.id });
    assert.equal(await tokens.rotateRefreshToken(refreshToken), u.id);
    await assert.rejects(() => tokens.rotateRefreshToken(refreshToken));
  });
  test('two refreshes with the same token at the same instant: exactly one wins', async () => {
    const u = await h.makeUser();
    const { refreshToken } = await tokens.issueTokenPair({ id: u.id });
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => tokens.rotateRefreshToken(refreshToken)));
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1, 'a stolen token could be replayed in parallel to get several sessions');
  });
  test('a revoked (logged-out) token is refused', async () => {
    const u = await h.makeUser();
    const { refreshToken } = await tokens.issueTokenPair({ id: u.id });
    await tokens.revokeRefreshToken(refreshToken);
    await assert.rejects(() => tokens.rotateRefreshToken(refreshToken));
  });
  test('an expired stored token is refused even if the signature is still valid', async () => {
    const u = await h.makeUser();
    const { refreshToken } = await tokens.issueTokenPair({ id: u.id });
    await h.models.RefreshToken.update({ expiresAt: new Date(Date.now() - 60000) }, { where: { userId: u.id } });
    await assert.rejects(() => tokens.rotateRefreshToken(refreshToken));
  });
  test('a validly signed token that was never issued is refused', async () => {
    const u = await h.makeUser();
    await assert.rejects(() => tokens.rotateRefreshToken(signRefreshToken({ sub: u.id })));
  });
  test('changing a password signs out every other session', async () => {
    const u = await h.makeUser();
    const a = await tokens.issueTokenPair({ id: u.id }); const b = await tokens.issueTokenPair({ id: u.id });
    await tokens.revokeAllUserTokens(u.id);
    await assert.rejects(() => tokens.rotateRefreshToken(a.refreshToken));
    await assert.rejects(() => tokens.rotateRefreshToken(b.refreshToken));
  });
  test("one person's token cannot be rotated into another person's session", async () => {
    const u1 = await h.makeUser(); const u2 = await h.makeUser();
    const { refreshToken } = await tokens.issueTokenPair({ id: u1.id });
    assert.equal(await tokens.rotateRefreshToken(refreshToken), u1.id);
    assert.notEqual(u1.id, u2.id);
  });
});

describe('passwords and the login endpoint', () => {
  let srv; let user;
  before(async () => {
    srv = await start();
    user = await h.makeUser({ password_hash: await hashPassword('Correct1Horse'), email: `login-${h.unique()}@example.com` });
    user.email = (await h.sequelize.query('SELECT email e FROM users WHERE id = ?', { replacements: [user.id] }))[0][0].e;
  });
  after(() => srv.close());
  test('passwords are hashed with bcrypt, salted', async () => {
    const a = await hashPassword('Same1Password'); const b = await hashPassword('Same1Password');
    assert.notEqual(a, b);
    assert.match(a, /^\$2[aby]\$/);
    assert.equal(await comparePassword('Same1Password', a), true);
    assert.equal(await comparePassword('same1password', a), false);
  });
  test('right password logs in and returns tokens but no secrets', async () => {
    const r = await srv.call('POST', '/auth/login', { body: { email: user.email, password: 'Correct1Horse' } });
    assert.equal(r.status, 200);
    assert.ok(r.json.data.accessToken);
    assert.ok(!('refreshToken' in r.json.data), 'the refresh token must not be readable by page scripts');
    const cookie = r.cookies.find((c) => c.startsWith('refreshToken='));
    assert.ok(cookie, 'refresh token cookie is set');
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);
    assert.match(cookie, /Path=\/api\/v1\/auth/);
    assert.ok(!/\$2[aby]\$/.test(r.text), 'a password hash was returned');
    assert.ok(!('passwordHash' in r.json.data.user));
  });
  test('wrong password and unknown email give the same answer (no account enumeration)', async () => {
    const wrong = await srv.call('POST', '/auth/login', { body: { email: user.email, password: 'Wrong1Password' } });
    const none = await srv.call('POST', '/auth/login', { body: { email: 'nobody@example.com', password: 'Wrong1Password' } });
    assert.equal(wrong.status, 401);
    assert.equal(none.status, 401);
    assert.equal(wrong.json.error.message, none.json.error.message);
  });
  test('a user with no password (social login) cannot be logged into with an empty or guessed one', async () => {
    const sso = await h.makeUser({ password_hash: null, email: `sso-${h.unique()}@example.com` });
    const email = (await h.sequelize.query('SELECT email e FROM users WHERE id = ?', { replacements: [sso.id] }))[0][0].e;
    for (const password of ['x', 'null', 'undefined']) assert.equal((await srv.call('POST', '/auth/login', { body: { email, password } })).status, 401);
  });
  test('injection-shaped input is just a failed login', async () => {
    for (const email of ["' OR 1=1 --@x.com", '{"$ne":null}']) assert.ok([400, 401, 422].includes((await srv.call('POST', '/auth/login', { body: { email, password: 'x' } })).status));
    const r = await srv.call('POST', '/auth/login', { body: { email: { $ne: null }, password: { $ne: null } } });
    assert.ok([400, 401, 422].includes(r.status));
  });
  test('refresh over HTTP: rotates once, the old cookie is dead', async () => {
    const login = await srv.call('POST', '/auth/login', { body: { email: user.email, password: 'Correct1Horse' } });
    const old = login.cookies.find((c) => c.startsWith('refreshToken=')).split(';')[0];
    const first = await srv.call('POST', '/auth/refresh-token', { headers: { Cookie: old } });
    const second = await srv.call('POST', '/auth/refresh-token', { headers: { Cookie: old } });
    assert.equal(first.status, 200, first.text.slice(0, 120));
    assert.ok(first.json.data.accessToken);
    assert.notEqual(first.cookies.find((c) => c.startsWith('refreshToken=')).split(';')[0], old, 'a new refresh token is issued');
    assert.equal(second.status, 401);
  });
  test('refresh with no cookie, or a junk cookie, is 401', async () => {
    assert.equal((await srv.call('POST', '/auth/refresh-token')).status, 401);
    assert.equal((await srv.call('POST', '/auth/refresh-token', { headers: { Cookie: 'refreshToken=junk' } })).status, 401);
  });
  test('logout kills the session server-side, not just in the browser', async () => {
    const login = await srv.call('POST', '/auth/login', { body: { email: user.email, password: 'Correct1Horse' } });
    const c = login.cookies.find((x) => x.startsWith('refreshToken=')).split(';')[0];
    await srv.call('POST', '/auth/logout', { headers: { Cookie: c } });
    assert.equal((await srv.call('POST', '/auth/refresh-token', { headers: { Cookie: c } })).status, 401);
  });
  test('a weak password is refused at signup', async () => {
    for (const password of ['short1A', 'alllowercase1', 'ALLUPPERCASE1', 'NoDigitsHere']) {
      const r = await srv.call('POST', '/auth/signup', { body: { name: 'Test User', email: `w-${h.unique()}@example.com`, password } });
      assert.ok([400, 422].includes(r.status), `${password} -> ${r.status}`);
    }
  });
});

describe('signed links for private files', () => {
  test('a fresh signature verifies for exactly that organization and key', () => {
    const { exp, sig } = signAssetAccess(1, 'logo.png');
    assert.equal(verifyAssetAccess(1, 'logo.png', exp, sig), true);
    assert.equal(verifyAssetAccess(2, 'logo.png', exp, sig), false, 'valid for another organization');
    assert.equal(verifyAssetAccess(1, 'other.png', exp, sig), false, 'valid for another file');
  });
  test('an expired link, a changed expiry, and missing parts are refused', () => {
    const { exp, sig } = signAssetAccess(1, 'a.png');
    assert.equal(verifyAssetAccess(1, 'a.png', Date.now() - 1, sig), false);
    assert.equal(verifyAssetAccess(1, 'a.png', exp + 3600000, sig), false, 'extending the expiry must break the signature');
    assert.equal(verifyAssetAccess(1, 'a.png', undefined, sig), false);
    assert.equal(verifyAssetAccess(1, 'a.png', exp, undefined), false);
    assert.equal(verifyAssetAccess(1, 'a.png', exp, 'x'), false);
  });
  test('links last at most about an hour', () => { const { exp } = signAssetAccess(1, 'a'); assert.ok(exp - Date.now() <= 3600000 + 1000); });
});
