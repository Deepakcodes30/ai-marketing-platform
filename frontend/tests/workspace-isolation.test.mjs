import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// Real store, real RTK Query, mocked network: two businesses with different products, personas, campaigns and learning records.
const storage = new Map();
globalThis.window = { localStorage: { getItem: (k) => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) } };

const { store } = await import('../src/store/store.js');
const { baseApi } = await import('../src/store/api/baseApi.js');
const { productApi } = await import('../src/store/api/productApi.js');
const { personaApi } = await import('../src/store/api/personaApi.js');
const { campaignBuilderApi } = await import('../src/store/api/campaignBuilderApi.js');
const { learningApi } = await import('../src/store/api/learningApi.js');
await import('../src/store/api/organizationApi.js');
await import('../src/store/api/userApi.js');
const { setCredentials } = await import('../src/store/slices/authSlice.js');
const { setActiveOrganization, clearActiveOrganization } = await import('../src/store/slices/workspaceSlice.js');
const { switchOrganization } = await import('../src/store/switchWorkspace.js');

const A = 1; const B = 2;
const DATA = {
  [A]: { products: [{ id: 11, name: 'Alpha Bag' }], personas: [{ id: 21, name: 'Alpha Buyer' }], drafts: [{ id: 31, name: 'Alpha Campaign' }], ledger: { learnings: [{ id: 41, claim: 'Alpha learning' }] } },
  [B]: { products: [{ id: 12, name: 'Beta Tea' }], personas: [{ id: 22, name: 'Beta Buyer' }], drafts: [{ id: 32, name: 'Beta Campaign' }], ledger: { learnings: [{ id: 42, claim: 'Beta learning' }] } },
};
const json = (data, status = 200) => new Response(JSON.stringify(status < 300 ? { success: true, data } : { success: false, error: { code: 'X', message: 'boom' } }), { status, headers: { 'content-type': 'application/json' } });
let gates; let failing; let persisted;
const installFetch = () => {
  gates = new Map(); failing = new Set(); persisted = [];
  globalThis.fetch = async (req) => {
    const path = new URL(req.url).pathname.replace('/api/v1', '');
    if (path === '/users/me/active-organization') { persisted.push(JSON.parse(await req.clone().text()).organizationId); return json({ ok: true }); }
    const m = path.match(/^\/organizations\/(\d+)\/(.+)$/);
    if (!m) return json({});
    const org = Number(m[1]); const what = m[2];
    if (gates.has(`${org}:${what}`)) await gates.get(`${org}:${what}`);
    if (failing.has(`${org}:${what}`)) return json(null, 500);
    const d = DATA[org];
    const body = { products: { products: d.products }, personas: { personas: d.personas }, 'campaign-drafts': { drafts: d.drafts }, 'learning/ledger': d.ledger }[what];
    return json(body || {});
  };
};
const gate = (key) => { let open; gates.set(key, new Promise((r) => { open = r; })); return open; };
const signIn = (org) => { store.dispatch(setCredentials({ accessToken: 't', user: { id: 1 } })); store.dispatch(setActiveOrganization(org)); };
const subscribe = (api, endpoint, arg) => store.dispatch(api.endpoints[endpoint].initiate(arg));
const names = () => JSON.stringify(Object.values(store.getState().api.queries).map((q) => q.data));
const loadAll = async (org) => Promise.all([
  subscribe(productApi, 'getProducts', org), subscribe(personaApi, 'getPersonas', org),
  subscribe(campaignBuilderApi, 'getCampaignDrafts', org), subscribe(learningApi, 'getLearningLedger', org),
]);

beforeEach(() => { store.dispatch(baseApi.util.resetApiState()); storage.clear(); store.dispatch({ type: 'auth/logout' }); installFetch(); signIn(A); });

describe('switching businesses', () => {
  test('nothing from the old business is left in the cache after a switch', async () => {
    await loadAll(A);
    assert.match(names(), /Alpha Bag/);
    await store.dispatch(switchOrganization(B));
    assert.doesNotMatch(names(), /Alpha/);
    assert.equal(store.getState().workspace.activeOrganizationId, B);
  });

  test('switching A -> B -> A shows each business only its own products, personas, campaigns and learnings', async () => {
    await loadAll(A);
    await store.dispatch(switchOrganization(B));
    await loadAll(B);
    assert.match(names(), /Beta Tea.*|Beta Buyer/);
    assert.doesNotMatch(names(), /Alpha/);
    await store.dispatch(switchOrganization(A));
    assert.doesNotMatch(names(), /Beta/, 'B is gone the moment A is chosen');
    await loadAll(A);
    assert.match(names(), /Alpha Bag/);
    assert.match(names(), /Alpha learning/);
    assert.doesNotMatch(names(), /Beta/);
  });

  test('a reply for the old business that lands AFTER the switch is dropped, not stored', async () => {
    const release = gate(`${A}:products`);
    const pending = subscribe(productApi, 'getProducts', A); // A's answer is still travelling
    await new Promise((r) => setTimeout(r, 5));
    await store.dispatch(switchOrganization(B));
    release(); await pending;
    await new Promise((r) => setTimeout(r, 10));
    assert.doesNotMatch(names(), /Alpha/);
    assert.equal(Object.keys(store.getState().api.queries).filter((k) => k.startsWith('getProducts')).length, 0);
  });

  test('while B is loading, a hook for B has no data (currentData is undefined) and A is not served', async () => {
    await loadAll(A);
    await store.dispatch(switchOrganization(B));
    const release = gate(`${B}:products`);
    const sub = subscribe(productApi, 'getProducts', B);
    const sel = productApi.endpoints.getProducts.select(B);
    assert.equal(sel(store.getState()).data, undefined);
    release(); await sub;
    assert.deepEqual(sel(store.getState()).data.products, DATA[B].products);
  });

  test('an error for the new business is an error, not the old business\'s data', async () => {
    await loadAll(A);
    await store.dispatch(switchOrganization(B));
    failing.add(`${B}:products`);
    await subscribe(productApi, 'getProducts', B);
    const r = productApi.endpoints.getProducts.select(B)(store.getState());
    assert.equal(r.isError, true);
    assert.equal(r.data, undefined);
    assert.doesNotMatch(names(), /Alpha/);
  });

  test('the signed-in person and their list of businesses survive a switch', async () => {
    globalThis.fetch = async (req) => { const p = new URL(req.url).pathname; return json(p.endsWith('/me') ? { user: { id: 1 } } : { organizations: [{ id: A }, { id: B }] }); };
    await store.dispatch(baseApi.endpoints.getMe.initiate());
    await store.dispatch(baseApi.endpoints.getOrganizations.initiate());
    await store.dispatch(switchOrganization(B));
    const keys = Object.values(store.getState().api.queries).map((q) => q.endpointName).sort();
    assert.deepEqual(keys, ['getMe', 'getOrganizations']);
    assert.equal(store.getState().auth.accessToken, 't');
  });

  test('switching to the business already open does nothing', async () => {
    await loadAll(A);
    await store.dispatch(switchOrganization(A));
    assert.match(names(), /Alpha Bag/);
    assert.deepEqual(persisted, []);
  });

  test('rapid A -> B -> A leaves A remembered on the server, and local state is A', async () => {
    installFetch();
    const p1 = store.dispatch(switchOrganization(B));
    const p2 = store.dispatch(switchOrganization(A));
    await Promise.all([p1, p2]);
    assert.equal(store.getState().workspace.activeOrganizationId, A);
    assert.equal(persisted[persisted.length - 1], A);
  });

  test('{remember:false} switches without telling the server', async () => {
    await store.dispatch(switchOrganization(B, { remember: false }));
    assert.deepEqual(persisted, []);
    assert.equal(store.getState().workspace.activeOrganizationId, B);
  });

  test('EVERY path is covered: even the plain setActiveOrganization action (not the thunk) drops the old business\'s cache', async () => {
    await loadAll(A);
    store.dispatch(setActiveOrganization(B));
    assert.doesNotMatch(names(), /Alpha/);
  });

  test('clearing the active business (sign-out, removed from a business) drops its cache too', async () => {
    await loadAll(A);
    store.dispatch(clearActiveOrganization());
    assert.equal(Object.keys(store.getState().api.queries).filter((k) => k.startsWith('getProducts')).length, 0);
    assert.doesNotMatch(names(), /Alpha/);
  });

  test('re-selecting the same business, or an unrelated action, keeps the cache', async () => {
    await loadAll(A);
    store.dispatch(setActiveOrganization(A));
    store.dispatch({ type: 'something/else' });
    assert.match(names(), /Alpha Bag/);
  });

  test('a business appearing for the first time (null -> A) and a switch made while a request for A is held both end with only A\'s data', async () => {
    store.dispatch(clearActiveOrganization());
    store.dispatch(setActiveOrganization(A));
    await loadAll(A);
    const release = gate(`${B}:personas`);
    const slow = subscribe(personaApi, 'getPersonas', B);
    store.dispatch(setActiveOrganization(A)); // no-op
    await store.dispatch(switchOrganization(B));
    await store.dispatch(switchOrganization(A));
    release(); await slow;
    await new Promise((r) => setTimeout(r, 10));
    assert.doesNotMatch(names(), /Beta/);
  });
});
