const h = require('../helpers/db');
const { start } = require('../helpers/http');
const crypto = require('node:crypto');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const env = require('../../src/config/env');
const { signState, verifyState } = require('../../src/utils/oauthState.util');
const metaAds = require('../../src/services/metaAds.service');
const googleAds = require('../../src/services/googleAds.service');

// Builds a state exactly the way the app does, but with a payload/timestamp of the test's choosing.
const craft = async (payload, { timestamp = Date.now(), nonce, secret = env.jwt.accessSecret } = {}) => {
  nonce = nonce || crypto.randomBytes(12).toString('hex');
  if (nonce !== 'none') await h.models.OAuthState.create({ nonce });
  const b64 = Buffer.from(JSON.stringify({ ...payload, nonce, timestamp })).toString('base64url');
  return `${b64}.${crypto.createHmac('sha256', secret).update(b64).digest('base64url')}`;
};
const bad = (p) => assert.rejects(p, (e) => (e.statusCode ?? e.status) === 400);

after(() => h.sequelize.close());

describe('OAuth state: forgery, tampering, expiry, replay', () => {
  test('a state round-trips its payload', async () => {
    const s = await signState({ organizationId: 7, userId: 9 });
    const p = await verifyState(s);
    assert.equal(p.organizationId, 7);
    assert.equal(p.userId, 9);
  });
  for (const [name, value] of [['empty', ''], ['undefined', undefined], ['null', null], ['no dot', 'abc'], ['only dot', '.'], ['junk', 'a.b']]) {
    test(`a ${name} state is refused`, () => bad(verifyState(value)));
  }
  test('a payload changed after signing (switching the organization) is refused', async () => {
    const s = await signState({ organizationId: 1, userId: 2 });
    const [b64, sig] = s.split('.');
    const p = JSON.parse(Buffer.from(b64, 'base64url').toString());
    p.organizationId = 999;
    await bad(verifyState(`${Buffer.from(JSON.stringify(p)).toString('base64url')}.${sig}`));
  });
  test('a signature made with another secret is refused', async () => bad(verifyState(await craft({ organizationId: 1, userId: 2 }, { secret: 'not-the-secret' }))));
  test('a truncated signature is refused', async () => { const s = await signState({ organizationId: 1, userId: 2 }); await bad(verifyState(s.slice(0, -4))); });
  test('a state older than 10 minutes is refused', async () => bad(verifyState(await craft({ organizationId: 1, userId: 2 }, { timestamp: Date.now() - 11 * 60 * 1000 }))));
  test('a state just under 10 minutes is accepted', async () => assert.ok(await verifyState(await craft({ organizationId: 1, userId: 2 }, { timestamp: Date.now() - 9 * 60 * 1000 }))));
  test('a correctly signed state whose nonce was never issued is refused', async () => bad(verifyState(await craft({ organizationId: 1, userId: 2 }, { nonce: 'none' }))));
  test('a state can be used once: the replay is refused', async () => {
    const s = await signState({ organizationId: 1, userId: 2 });
    await verifyState(s);
    await bad(verifyState(s));
  });
  test('two callbacks at the same instant: exactly one wins', async () => {
    const s = await signState({ organizationId: 1, userId: 2 });
    const results = await Promise.allSettled(Array.from({ length: 8 }, () => verifyState(s)));
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  });
  test('a failed verification does not burn a valid nonce', async () => {
    const s = await signState({ organizationId: 1, userId: 2 });
    await bad(verifyState(`${s}x`));
    assert.ok(await verifyState(s));
  });
});

describe('OAuth: who may start or finish a connection', () => {
  let srv; let A; let B; let viewer; let editor; let savedAppId;
  before(async () => {
    savedAppId = env.meta.appId;
    env.meta.appId = env.meta.appId || 'test-meta-app-id'; // the connect link needs the app's public id; a machine without a real .env has none
    srv = await start();
    A = await h.makeWorkspace(); B = await h.makeWorkspace();
    viewer = await A.withRole('viewer'); editor = await A.withRole('editor');
  });
  after(async () => { env.meta.appId = savedAppId; await srv.close(); });

  for (const provider of ['meta-ads', 'google-ads', 'social-accounts']) {
    test(`${provider}: a stranger cannot get a connect link for someone else's organization`, async () => {
      const r = await srv.call('GET', `/organizations/${A.org}/${provider}/connect-url`, { token: B.owner.token });
      assert.ok([403, 404].includes(r.status), `${r.status}`);
      assert.ok(!r.text.includes('state='), 'no signed state was handed out');
    });
    test(`${provider}: a viewer cannot get a connect link`, async () => {
      const r = await srv.call('GET', `/organizations/${A.org}/${provider}/connect-url`, { token: viewer.token });
      assert.equal(r.status, 403);
    });
    test(`${provider}: an owner and an editor can`, async () => {
      for (const u of [A.owner, editor]) {
        const r = await srv.call('GET', `/organizations/${A.org}/${provider}/connect-url`, { token: u.token });
        assert.equal(r.status, 200, `${provider} ${r.status} ${r.text.slice(0, 120)}`);
        assert.match(r.json.data.url, /state=/);
      }
    });
  }
  test('the state handed out is bound to the organization and the person who asked', async () => {
    const r = await srv.call('GET', `/organizations/${A.org}/meta-ads/connect-url`, { token: editor.token });
    const state = new URL(r.json.data.url).searchParams.get('state');
    const p = await verifyState(state);
    assert.equal(p.organizationId, String(A.org));
    assert.equal(p.userId, editor.id);
  });
  test('a callback whose state belongs to someone who is NOT a member is refused before any code is exchanged', async () => {
    const forged = await signState({ organizationId: A.org, userId: B.owner.id }); // validly signed, but B is a stranger to A
    for (const svc of [metaAds, googleAds]) {
      await assert.rejects(async () => svc.handleCallback('code', await signStateCopy(forged)), (e) => [400, 403, 404].includes(e.statusCode ?? e.status));
    }
  });
  test('a callback for a person who has since been removed is refused', async () => {
    const leaver = await A.withRole('editor');
    const s = await signState({ organizationId: A.org, userId: leaver.id });
    await h.sequelize.query('DELETE FROM organization_members WHERE user_id = ?', { replacements: [leaver.id] });
    await assert.rejects(() => metaAds.handleCallback('code', s), (e) => [403, 404].includes(e.statusCode ?? e.status));
  });
  test('the callback endpoints with a bad state never crash and never connect anything', async () => {
    const before = (await h.sequelize.query('SELECT COUNT(*) n FROM meta_ad_accounts'))[0][0].n;
    for (const p of ['/meta-ads/callback', '/google-ads/callback', '/social-accounts/callback']) {
      const res = await fetch(`${srv.base}/api/v1${p}?code=x&state=garbage`, { redirect: 'manual' });
      assert.ok(res.status < 500, `${p} -> ${res.status}`);
    }
    assert.equal((await h.sequelize.query('SELECT COUNT(*) n FROM meta_ad_accounts'))[0][0].n, before);
  });
});

// each verification consumes its state, so the membership-refusal test needs a fresh copy of the same payload
async function signStateCopy(original) {
  const p = JSON.parse(Buffer.from(original.split('.')[0], 'base64url').toString());
  return signState({ organizationId: p.organizationId, userId: p.userId });
}
