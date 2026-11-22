import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// Browser globals the slices touch.
const storage = new Map();
globalThis.window = { localStorage: { getItem: (k) => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) } };

const { store } = await import('../src/store/store.js');
const { baseApi, endSession, beginSession } = await import('../src/store/api/baseApi.js');
await import('../src/store/api/organizationApi.js');
await import('../src/store/api/userApi.js');
const { setCredentials } = await import('../src/store/slices/authSlice.js');
const { setActiveOrganization } = await import('../src/store/slices/workspaceSlice.js');

const ok = (data) => new Response(JSON.stringify({ success: true, data }), { status: 200, headers: { 'content-type': 'application/json' } });
const unauthorized = () => new Response(JSON.stringify({ success: false, error: { code: 'UNAUTHORIZED', message: 'no' } }), { status: 401, headers: { 'content-type': 'application/json' } });

let calls;
const installFetch = (handler) => { calls = []; globalThis.fetch = async (req) => { const path = new URL(req.url).pathname.replace('/api/v1', ''); calls.push(`${req.method} ${path}`); return handler(path, req); }; };
const cachedKeys = () => Object.keys(store.getState().api.queries);
const signIn = (token = 'old-token', org = 7) => { store.dispatch(setCredentials({ accessToken: token, user: { id: 1 } })); store.dispatch(setActiveOrganization(org)); };

beforeEach(() => { store.dispatch(baseApi.util.resetApiState()); storage.clear(); store.dispatch({ type: 'auth/logout' }); });

describe('endSession', () => {
  test('clears auth, the active workspace (state and localStorage) and the whole RTK Query cache', async () => {
    installFetch((p) => ok(p === '/users/me' ? { user: { id: 1, name: 'A' } } : { organizations: [{ id: 7 }] }));
    signIn();
    await store.dispatch(baseApi.endpoints.getMe.initiate());
    await store.dispatch(baseApi.endpoints.getOrganizations.initiate());
    assert.equal(cachedKeys().length, 2, 'precondition: data is cached');
    assert.equal(storage.get('activeOrganizationId'), '7');

    endSession(store.dispatch);

    assert.deepEqual(cachedKeys(), []);
    const s = store.getState();
    assert.equal(s.auth.accessToken, null);
    assert.equal(s.auth.user, null);
    assert.equal(s.auth.status, 'unauthenticated');
    assert.equal(s.workspace.activeOrganizationId, null);
    assert.equal(storage.has('activeOrganizationId'), false);
  });
  test('auth and workspace are cleared before the cache, so re-subscribing components see "no session" first', () => {
    const order = [];
    endSession((action) => order.push(action.type));
    assert.deepEqual(order, ['auth/logout', 'workspace/clearActiveOrganization', 'api/resetApiState']);
  });
  test('is safe to call twice and when already signed out', () => {
    endSession(store.dispatch); endSession(store.dispatch);
    assert.equal(store.getState().auth.status, 'unauthenticated');
  });
});

describe('a failed silent refresh ends the session', () => {
  test('401 then a failed refresh wipes everything, including other cached data', async () => {
    installFetch((p) => (p === '/organizations' ? ok({ organizations: [{ id: 7 }] }) : unauthorized()));
    signIn();
    await store.dispatch(baseApi.endpoints.getOrganizations.initiate()); // cached while the session was still good
    assert.equal(cachedKeys().length, 1);

    await store.dispatch(baseApi.endpoints.getMe.initiate()); // 401 -> refresh 401 -> session over

    assert.deepEqual(cachedKeys(), [], 'no tenant data survives');
    assert.equal(store.getState().auth.accessToken, null);
    assert.equal(store.getState().workspace.activeOrganizationId, null);
    assert.equal(storage.has('activeOrganizationId'), false);
    assert.ok(calls.includes('POST /auth/refresh-token'));
  });
  test('a wrong password (401 from /auth/login) keeps its own error: no refresh, no session wipe', async () => {
    const { authApi } = await import('../src/store/api/authApi.js');
    installFetch(() => new Response(JSON.stringify({ success: false, error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' } }), { status: 401, headers: { 'content-type': 'application/json' } }));
    const r = await store.dispatch(authApi.endpoints.login.initiate({ email: 'a@b.co', password: 'x' }));
    assert.equal(r.error.data.message, 'Invalid email or password.');
    assert.deepEqual(calls, ['POST /auth/login'], 'no refresh was attempted');
  });
  test('a network failure during refresh also ends the session (fail closed)', async () => {
    installFetch((p) => { if (p === '/auth/refresh-token') throw new TypeError('network down'); return unauthorized(); });
    signIn();
    await store.dispatch(baseApi.endpoints.getMe.initiate());
    assert.equal(store.getState().auth.status, 'unauthenticated');
    assert.deepEqual(cachedKeys(), []);
  });
  test('a successful refresh keeps the cache and the workspace and retries the request with the new token', async () => {
    let meCalls = 0; const seenTokens = [];
    installFetch((p, req) => {
      if (p === '/auth/refresh-token') return ok({ accessToken: 'new-token', user: { id: 1 } });
      if (p === '/users/me') { meCalls += 1; seenTokens.push(req.headers.get('authorization')); return meCalls === 1 ? unauthorized() : ok({ user: { id: 1 } }); }
      return ok({ organizations: [] });
    });
    signIn();
    await store.dispatch(baseApi.endpoints.getOrganizations.initiate());
    const res = await store.dispatch(baseApi.endpoints.getMe.initiate());
    assert.equal(res.status, 'fulfilled');
    assert.deepEqual(seenTokens, ['Bearer old-token', 'Bearer new-token']);
    assert.equal(cachedKeys().length, 2);
    assert.equal(store.getState().workspace.activeOrganizationId, 7);
    assert.equal(store.getState().auth.status, 'authenticated');
  });
  test('several requests failing at once share ONE refresh (rotating tokens must not sign the person out)', async () => {
    let refreshes = 0; const attempts = {};
    installFetch(async (p) => {
      if (p === '/auth/refresh-token') { refreshes += 1; await new Promise((r) => setTimeout(r, 20)); return refreshes === 1 ? ok({ accessToken: 'new-token' }) : unauthorized(); }
      attempts[p] = (attempts[p] || 0) + 1;
      return attempts[p] === 1 ? unauthorized() : ok({ organizations: [], organization: { id: 1 }, user: { id: 1 } });
    });
    signIn();
    const results = await Promise.all([
      store.dispatch(baseApi.endpoints.getMe.initiate()),
      store.dispatch(baseApi.endpoints.getOrganizations.initiate()),
      store.dispatch(baseApi.endpoints.getOrganization.initiate(1)),
    ]);
    assert.equal(refreshes, 1, 'one refresh, not three');
    assert.deepEqual(results.map((r) => r.status), ['fulfilled', 'fulfilled', 'fulfilled']);
    assert.equal(store.getState().auth.status, 'authenticated');
  });
});

describe('in-flight work and sign-in', () => {
  test('a response that arrives AFTER sign-out does not put the old user\'s data back in the cache', async () => {
    let release;
    installFetch(() => new Promise((resolve) => { release = () => resolve(ok({ user: { id: 1, name: 'Previous user' } })); }));
    signIn();
    const pending = store.dispatch(baseApi.endpoints.getMe.initiate());
    await new Promise((r) => setTimeout(r, 10));
    endSession(store.dispatch);
    release();
    await pending.catch(() => {});
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(cachedKeys(), [], 'late response was ignored');
  });
  test('beginSession drops a previous user\'s cache and remembered workspace before storing the new credentials', async () => {
    installFetch(() => ok({ user: { id: 1, name: 'User A' } }));
    signIn('a-token', 7);
    await store.dispatch(baseApi.endpoints.getMe.initiate());
    assert.equal(cachedKeys().length, 1);

    beginSession(store.dispatch, { accessToken: 'b-token', user: { id: 2 } });

    assert.deepEqual(cachedKeys(), []);
    assert.equal(store.getState().workspace.activeOrganizationId, null);
    assert.equal(storage.has('activeOrganizationId'), false);
    assert.equal(store.getState().auth.accessToken, 'b-token');
    assert.equal(store.getState().auth.status, 'authenticated');
  });
});

describe('verification became mandatory while a session was open', () => {
  test('a 403 EMAIL_NOT_VERIFIED from the API ends the session and clears the cache and workspace', async () => {
    installFetch((p) => (p === '/organizations' ? ok({ organizations: [] }) : new Response(JSON.stringify({ success: false, error: { code: 'EMAIL_NOT_VERIFIED', message: 'verify' } }), { status: 403, headers: { 'content-type': 'application/json' } })));
    signIn();
    await store.dispatch(baseApi.endpoints.getOrganizations.initiate());
    await store.dispatch(baseApi.endpoints.getMe.initiate());
    assert.equal(store.getState().auth.status, 'unauthenticated');
    assert.equal(store.getState().workspace.activeOrganizationId, null);
    assert.deepEqual(cachedKeys(), []);
  });
  test('an ordinary 403 (no permission) does not sign the person out', async () => {
    installFetch(() => new Response(JSON.stringify({ success: false, error: { code: 'FORBIDDEN', message: 'no' } }), { status: 403, headers: { 'content-type': 'application/json' } }));
    signIn();
    await store.dispatch(baseApi.endpoints.getMe.initiate());
    assert.equal(store.getState().auth.status, 'authenticated');
  });
});
