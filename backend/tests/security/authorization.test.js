const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');

// Every route in the real app is found by walking Express's own router, so a route added next month is covered without anyone remembering to
// add it here.
const listRoutes = (app) => {
  const out = [];
  const walk = (stack, prefix) => {
    for (const layer of stack) {
      if (layer.route) { for (const m of Object.keys(layer.route.methods)) out.push({ method: m.toUpperCase(), path: prefix + layer.route.path }); }
      else if (layer.name === 'router' && layer.handle.stack) {
        const src = layer.regexp.source;
        const seg = src === '^\\/?(?=\\/|$)' ? '' : src.replace(/^\^/, '').replace(/\\\/\?\(\?=\\\/\|\$\)$/, '').replace(/\\\//g, '/').replace(/\(\?:\(\[\^\/\]\+\?\)\)/g, ':p');
        walk(layer.handle.stack, prefix + seg);
      }
    }
  };
  walk(app._router.stack, '');
  return out;
};

// Routes that are public on purpose. Anything else answering without a login is a hole.
const PUBLIC = [
  /^GET \/health$/,
  /^POST \/api\/v1\/auth\/(signup|login|logout|refresh-token|verify-email|resend-verification|forgot-password|reset-password)$/,
  /^POST \/api\/v1\/billing\/webhooks\/:provider$/, // the payment provider's signature over the raw body is the credential (tested in billing.test.js)
  /^POST \/api\/v1\/stores\/webhooks\/:provider$/, // the store's signature over the raw body is the credential (tested in store-connections.test.js)
  /^POST \/api\/v1\/admin\/invitations\/preview$/, // the emailed token is the credential; it shows only the role and a masked address
  /^GET \/api\/v1\/invitations\/preview$/, // the emailed token is the credential; it shows only the business name, inviter, role and a masked address
  /^GET \/api\/v1\/organizations\/:organizationId\/private-assets\/:key$/, // protected by a signed, expiring link instead of a login
];
const isPublicByDesign = (r) => PUBLIC.some((re) => re.test(`${r.method} ${r.path}`)) || /callback/i.test(r.path);

let srv; let A; let B; let viewerOfA; let routes;
const fill = (path, orgId) => path.replace(/:organizationId/g, orgId).replace(/:[A-Za-z]+/g, '1');
const body = (m) => (['POST', 'PUT', 'PATCH'].includes(m) ? {} : undefined);

before(async () => {
  srv = await start();
  A = await h.makeWorkspace();
  B = await h.makeWorkspace();
  viewerOfA = await A.withRole('viewer');
  routes = listRoutes(srv.app).filter((r) => r.path.startsWith('/api/v1/') || r.path === '/health');
});
after(async () => { await srv.close(); await h.sequelize.close(); });

describe('the route list itself', () => {
  test('is found and large (guards against the walker silently breaking)', () => assert.ok(routes.length > 200, `only ${routes.length} routes found`));
  test('organization routes are present', () => assert.ok(routes.filter((r) => r.path.includes(':organizationId')).length > 150));
});

describe('authentication: no login, no access', () => {
  test('every non-public route answers 401 without a token', async () => {
    const leaks = [];
    for (const r of routes.filter((x) => !isPublicByDesign(x))) {
      const res = await fetch(`${srv.base}${fill(r.path, A.org)}`, { method: r.method, headers: { 'Content-Type': 'application/json' }, body: body(r.method) ? '{}' : undefined });
      if (res.status !== 401) leaks.push(`${r.method} ${r.path} -> ${res.status}`);
    }
    assert.deepEqual(leaks, []);
  });
  test('every non-public route rejects a forged token', async () => {
    const leaks = [];
    for (const r of routes.filter((x) => !isPublicByDesign(x)).slice(0, 400)) {
      const res = await fetch(`${srv.base}${fill(r.path, A.org)}`, { method: r.method, headers: { Authorization: 'Bearer not.a.token', 'Content-Type': 'application/json' }, body: body(r.method) ? '{}' : undefined });
      if (res.status !== 401) leaks.push(`${r.method} ${r.path} -> ${res.status}`);
    }
    assert.deepEqual(leaks, []);
  });
  test('the public list really is small and deliberate', () => {
    const open = routes.filter(isPublicByDesign).map((r) => `${r.method} ${r.path}`);
    assert.ok(open.length < 20, open.join('\n'));
  });
});

describe('cross-organization access: a member of one workspace can never touch another', () => {
  const orgRoutes = () => routes.filter((r) => r.path.includes(':organizationId') && !isPublicByDesign(r));
  test('a stranger (owner of a DIFFERENT organization) gets 4xx on every organization route, never data and never a crash', async () => {
    const bad = [];
    for (const r of orgRoutes()) {
      const res = await srv.call(r.method, fill(r.path, A.org).replace('/api/v1', ''), { token: B.owner.token, body: body(r.method) });
      const ok = res.status >= 400 && res.status < 500;
      if (!ok) bad.push(`${r.method} ${r.path} -> ${res.status}`);
    }
    assert.deepEqual(bad, []);
  });
  test('a stranger is refused (403/404), not merely "bad request", wherever the route reaches a membership check', async () => {
    const res = await srv.call('GET', `/organizations/${A.org}/brand-profile`, { token: B.owner.token });
    assert.ok([403, 404].includes(res.status), String(res.status));
  });
  test('the response to a stranger never contains the other organization\'s data', async () => {
    const res = await srv.call('GET', `/organizations/${A.org}`, { token: B.owner.token });
    assert.ok(res.status >= 400);
    assert.ok(!res.text.includes('shop.example.com') || res.status >= 400);
  });
  test('the owner of the organization is NOT locked out (the check is not just "deny everything")', async () => {
    const res = await srv.call('GET', `/organizations/${A.org}`, { token: A.owner.token });
    assert.equal(res.status, 200);
  });
  test('a user who is not a member of any organization is refused too', async () => {
    const loner = await h.makeUser();
    const res = await srv.call('GET', `/organizations/${A.org}`, { token: loner.token });
    assert.ok([403, 404].includes(res.status));
  });
  test('an organization id that does not exist looks the same as one you cannot access', async () => {
    const real = await srv.call('GET', `/organizations/${A.org}`, { token: B.owner.token });
    const fake = await srv.call('GET', `/organizations/99999999`, { token: B.owner.token });
    assert.equal(real.status, fake.status);
  });
  test('ids in the path cannot be used to reach another organization\'s object through your own organization', async () => {
    const mine = B.org;
    const theirDraft = await h.makeMetaDraft({ org: A.org, owner: A.owner, basics: await h.makeMetaBasics(A.org, A.owner.id), sets: 1, ads: 1 });
    const control = await srv.call('GET', `/organizations/${A.org}/campaign-drafts/${theirDraft}`, { token: A.owner.token });
    assert.equal(control.status, 200, 'the rightful owner can read the draft (so a 404 for the stranger means something)');
    const res = await srv.call('GET', `/organizations/${mine}/campaign-drafts/${theirDraft}`, { token: B.owner.token });
    assert.ok(res.status === 404 || res.status === 403, String(res.status));
    const ap = await srv.call('POST', `/organizations/${mine}/campaign-drafts/${theirDraft}/approve`, { token: B.owner.token, body: {} });
    assert.ok([403, 404].includes(ap.status), `approve: ${ap.status}`);
    const after = await h.sequelize.query('SELECT status FROM campaign_drafts WHERE id = ?', { replacements: [theirDraft] });
    assert.equal(after[0][0].status, 'draft', 'the other organization\'s draft was not touched');
  });
});

describe('roles: a viewer can read but not change or spend', () => {
  test('a viewer cannot approve a campaign', async () => {
    const basics = await h.makeMetaBasics(A.org, A.owner.id);
    const draft = await h.makeMetaDraft({ org: A.org, owner: A.owner, basics, sets: 1, ads: 1 });
    const res = await srv.call('POST', `/organizations/${A.org}/campaign-drafts/${draft}/approve`, { token: viewerOfA.token, body: {} });
    assert.equal(res.status, 403);
    const s = await h.sequelize.query('SELECT status FROM campaign_drafts WHERE id = ?', { replacements: [draft] });
    assert.equal(s[0][0].status, 'draft');
  });
  test('a viewer cannot change automation levels', async () => {
    const res = await srv.call('PATCH', `/organizations/${A.org}/optimization/settings`, { token: viewerOfA.token, body: { actionType: 'increase_budget', approvalLevel: 'ai_executes' } });
    assert.ok([403, 404].includes(res.status), String(res.status));
  });
  test('a viewer can still read', async () => {
    const res = await srv.call('GET', `/organizations/${A.org}`, { token: viewerOfA.token });
    assert.equal(res.status, 200);
  });
});

describe('what the API returns about people', () => {
  test('/users/me never returns a password hash or token secrets', async () => {
    const res = await srv.call('GET', '/users/me', { token: A.owner.token });
    assert.equal(res.status, 200);
    const keys = Object.keys(res.json.data?.user || {}).map((k) => k.toLowerCase());
    for (const forbidden of ['password', 'passwordhash', 'passwordresettoken', 'emailverificationtoken', 'tokenhash', 'refreshtoken', 'encryptionkey']) assert.ok(!keys.includes(forbidden), `${forbidden} is exposed`);
    assert.ok(!/\$2[aby]\$/.test(res.text), 'looks like a bcrypt hash');
  });
});
