import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Real store, real RTK Query, mocked network.
const storage = new Map();
globalThis.window = { localStorage: { getItem: (k) => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) } };

const { store } = await import('../src/store/store.js');
const { baseApi } = await import('../src/store/api/baseApi.js');
const { creditsApi } = await import('../src/store/api/creditsApi.js');
const { hookApi } = await import('../src/store/api/hookApi.js');
await import('../src/store/api/organizationApi.js');
await import('../src/store/api/userApi.js');
const { setCredentials } = await import('../src/store/slices/authSlice.js');
const { setActiveOrganization, clearActiveOrganization } = await import('../src/store/slices/workspaceSlice.js');
const { dismissCreditsNotice } = await import('../src/store/slices/creditsSlice.js');
const { switchOrganization } = await import('../src/store/switchWorkspace.js');
const { REFRESH_DELAY_MS } = await import('../src/store/creditsMiddleware.js');
const util = await import('../src/utils/credits.js');

const A = 1; const B = 2;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const json = (data, status = 200, error) => new Response(JSON.stringify(status < 300 ? { success: true, data } : { success: false, error }), { status, headers: { 'content-type': 'application/json' } });
let balances; let calls; let generate;
const installFetch = () => {
  calls = [];
  generate = () => json({ hooks: [] });
  globalThis.fetch = async (req) => {
    const path = new URL(req.url).pathname.replace('/api/v1', '');
    calls.push(`${req.method} ${path}`);
    const m = path.match(/^\/organizations\/(\d+)\/credits$/);
    if (m && req.method === 'GET') return json(balances[Number(m[1])]);
    if (/\/hooks\/generate$/.test(path)) return generate();
    if (path === '/organizations' || path === '/users/me') return json({ organizations: [] });
    return json({});
  };
};
const enforced = (balance, extra = {}) => ({ mode: 'enforce', enabled: true, balance, pending: 0, plan: { name: 'Starter', slug: 'starter', monthlyCredits: 300, billingPeriod: 'monthly' }, nextReset: '2026-11-01T00:00:00.000Z', lots: [], ...extra });
const creditCalls = () => calls.filter((c) => /\/credits$/.test(c)).length;

beforeEach(async () => {
  storage.clear();
  balances = { [A]: enforced(300), [B]: enforced(7) };
  installFetch();
  store.dispatch(baseApi.util.resetApiState());
  store.dispatch(setCredentials({ accessToken: 'tok', user: { id: 1 } }));
  store.dispatch(setActiveOrganization(A));
  store.dispatch(dismissCreditsNotice());
});

describe('after a paid action the balance refreshes by itself', () => {
  test('when credits are in use, finishing an action reloads the balance once (several quick actions are one reload)', async () => {
    await store.dispatch(creditsApi.endpoints.getCredits.initiate(A)).unwrap();
    assert.equal(creditCalls(), 1);
    balances[A] = enforced(299);
    await Promise.all([1, 2, 3].map(() => store.dispatch(hookApi.endpoints.generateHooks.initiate({ organizationId: A, topic: 'summer sale' })).unwrap()));
    await wait(REFRESH_DELAY_MS + 250);
    assert.equal(creditCalls(), 2, 'exactly one reload for three actions');
    assert.equal(creditsApi.endpoints.getCredits.select(A)(store.getState()).data.balance, 299);
  });
  test('when credits are off for the workspace, actions cause no extra requests at all', async () => {
    balances[A] = { mode: 'off', enabled: false };
    await store.dispatch(creditsApi.endpoints.getCredits.initiate(A)).unwrap();
    await store.dispatch(hookApi.endpoints.generateHooks.initiate({ organizationId: A, topic: 'summer sale' })).unwrap();
    await wait(REFRESH_DELAY_MS + 250);
    assert.equal(creditCalls(), 1);
  });
  test('a failed action also reloads the balance (the server may have refunded it)', async () => {
    await store.dispatch(creditsApi.endpoints.getCredits.initiate(A)).unwrap();
    generate = () => json(null, 502, { code: 'AI_FAILED', message: 'The AI could not do that.' });
    await assert.rejects(() => store.dispatch(hookApi.endpoints.generateHooks.initiate({ organizationId: A, topic: 'summer sale' })).unwrap());
    await wait(REFRESH_DELAY_MS + 250);
    assert.equal(creditCalls(), 2);
    assert.equal(store.getState().credits.notice, null, 'an ordinary failure raises no credits banner');
  });
});

describe('running out of credits', () => {
  const refuse = () => { generate = () => json(null, 402, { code: 'INSUFFICIENT_CREDITS', message: 'You do not have enough credits for this.', details: { required: 8, available: 3, action: 'creative_generate' } }); };
  test('a 402 raises one banner carrying what was needed and what there is, and reloads the balance', async () => {
    await store.dispatch(creditsApi.endpoints.getCredits.initiate(A)).unwrap();
    refuse();
    await assert.rejects(() => store.dispatch(hookApi.endpoints.generateHooks.initiate({ organizationId: A, topic: 'summer sale' })).unwrap());
    assert.deepEqual(store.getState().credits.notice, { required: 8, available: 3, action: 'creative_generate', organizationId: A });
    await wait(REFRESH_DELAY_MS + 250);
    assert.equal(creditCalls(), 2);
  });
  test('the banner works even before the balance has ever been loaded', async () => {
    refuse();
    await assert.rejects(() => store.dispatch(hookApi.endpoints.generateHooks.initiate({ organizationId: A, topic: 'summer sale' })).unwrap());
    assert.equal(store.getState().credits.notice.required, 8);
  });
  test('it can be dismissed, and it does not follow the person into another workspace or past logout', async () => {
    refuse();
    await assert.rejects(() => store.dispatch(hookApi.endpoints.generateHooks.initiate({ organizationId: A, topic: 'summer sale' })).unwrap());
    store.dispatch(dismissCreditsNotice());
    assert.equal(store.getState().credits.notice, null);
    await assert.rejects(() => store.dispatch(hookApi.endpoints.generateHooks.initiate({ organizationId: A, topic: 'summer sale' })).unwrap());
    assert.ok(store.getState().credits.notice);
    store.dispatch(setActiveOrganization(B));
    assert.equal(store.getState().credits.notice, null);
    await assert.rejects(() => store.dispatch(hookApi.endpoints.generateHooks.initiate({ organizationId: B, topic: 'summer sale' })).unwrap());
    store.dispatch({ type: 'auth/logout' });
    assert.equal(store.getState().credits.notice, null);
  });
});

describe('one workspace never shows another\'s credits', () => {
  test('switching workspace removes the old balance, and the new one is its own', async () => {
    await store.dispatch(creditsApi.endpoints.getCredits.initiate(A)).unwrap();
    assert.equal(creditsApi.endpoints.getCredits.select(A)(store.getState()).data.balance, 300);
    await store.dispatch(switchOrganization(B));
    assert.equal(creditsApi.endpoints.getCredits.select(A)(store.getState()).data, undefined, 'A\'s balance is gone from the cache');
    const b = await store.dispatch(creditsApi.endpoints.getCredits.initiate(B)).unwrap();
    assert.equal(b.balance, 7);
  });
  test('a late refresh timer from one workspace does not reload credits for the one now open', async () => {
    await store.dispatch(creditsApi.endpoints.getCredits.initiate(A)).unwrap();
    await store.dispatch(hookApi.endpoints.generateHooks.initiate({ organizationId: A, topic: 'summer sale' })).unwrap();
    store.dispatch(clearActiveOrganization());
    const before = creditCalls();
    await wait(REFRESH_DELAY_MS + 250);
    assert.equal(creditCalls(), before);
  });
});

describe('what the meter shows', () => {
  const { meterModel, levelFor, noticeText, isInsufficientCredits, creditDetails, formatDate } = util;
  test('nothing while loading, when credits are off, or while only being measured in the background', () => {
    assert.equal(meterModel(undefined), null);
    assert.equal(meterModel({ mode: 'off', enabled: false }), null);
    assert.equal(meterModel(enforced(100, { mode: 'shadow' })), null);
  });
  test('a monthly plan shows its balance, a percentage of the allowance, and the renewal date', () => {
    assert.deepEqual(meterModel(enforced(150)), { balance: 150, allowance: 300, level: 'ok', percent: 50, planName: 'Starter', caption: 'Renews Nov 1' });
  });
  test('the trial shows when it ends, taken from its soonest-expiring credits, and never "renews"', () => {
    const m = meterModel(enforced(80, { nextReset: null, plan: { name: 'Trial', slug: 'trial', monthlyCredits: 100, billingPeriod: 'one_time' }, lots: [{ expiresAt: '2026-10-26T10:00:00.000Z' }] }));
    assert.equal(m.caption, 'Trial ends Oct 26');
    assert.equal(m.percent, 80);
  });
  test('levels: under a fifth is low, zero (or nonsense) is empty; extra top-up credits never push the bar past full', () => {
    assert.equal(levelFor(100, 300), 'ok');
    assert.equal(levelFor(59, 300), 'low');
    assert.equal(levelFor(0, 300), 'empty');
    assert.equal(levelFor(-3, 300), 'empty');
    assert.equal(levelFor(undefined, 300), 'empty');
    assert.equal(meterModel(enforced(900)).percent, 100);
  });
  test('only a real 402 with the credits code is "out of credits"', () => {
    assert.equal(isInsufficientCredits({ status: 402, data: { code: 'INSUFFICIENT_CREDITS' } }), true);
    assert.equal(isInsufficientCredits({ status: 402, data: { code: 'SOMETHING_ELSE' } }), false);
    assert.equal(isInsufficientCredits({ status: 403, data: { code: 'INSUFFICIENT_CREDITS' } }), false);
    assert.equal(isInsufficientCredits(undefined), false);
    assert.deepEqual(creditDetails({ data: { details: { required: 4, available: 1, action: 'x' } } }), { required: 4, available: 1, action: 'x' });
    assert.deepEqual(creditDetails({}), { required: null, available: null, action: null });
  });
  test('the banner text is specific, handles singular and missing numbers, and mentions the renewal', () => {
    assert.equal(noticeText({ required: 8, available: 3 }, 'Nov 1'), 'Not enough credits. This needs 8 credits and you have 3. Your credits renew on Nov 1.');
    assert.equal(noticeText({ required: 1, available: 0 }, null), 'Not enough credits. This needs 1 credit and you have 0.');
    assert.equal(noticeText({ required: null, available: null }, null), 'Not enough credits. This needs more credits than you have.');
    assert.equal(formatDate('nope'), null);
  });
});

describe('the layout shows them', () => {
  const layout = fs.readFileSync(new URL('../src/components/layout/AppLayout.js', import.meta.url), 'utf8');
  test('the meter is in the sidebar (desktop and the mobile drawer share it) and the banner sits above the page', () => {
    assert.match(layout, /<CreditsMeter/);
    assert.match(layout, /<CreditsNotice \/>/);
    assert.ok(layout.indexOf('<CreditsNotice />') < layout.indexOf('{children}'));
  });
  test('the meter reads the CURRENT workspace\'s data only, so a slow switch can never show the old number', () => {
    const src = fs.readFileSync(new URL('../src/components/layout/CreditsMeter.js', import.meta.url), 'utf8');
    assert.match(src, /currentData/);
    assert.doesNotMatch(src, /\bdata\b\s*[,}]\s*=\s*useGetCreditsQuery|\{\s*data\s*\}\s*=\s*useGetCreditsQuery/);
  });
});
