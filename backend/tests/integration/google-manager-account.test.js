// A Google Ads client account reached THROUGH a manager (MCC) account needs the manager's id sent as the login-customer-id header on every call, otherwise Google refuses.
// These tests prove, against a stand-in Google, that connecting finds the clients under a manager, stores which manager each is reached through, and that every later
// call for such an account sends the header - and that an account opened directly behaves exactly as before (no header).
const h = require('../helpers/db');
const { test, describe, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const { encrypt } = require('../../src/utils/tokenEncryption.util');
const { signState } = require('../../src/utils/oauthState.util');
const { googleAdsHeaders } = require('../../src/utils/googleAdsHeaders.util');
const googleAds = require('../../src/services/googleAds.service');
const { GoogleAdAccount } = require('../../src/models');

after(() => h.sequelize.close());
const origPost = axios.post; const origGet = axios.get;
afterEach(() => { axios.post = origPost; axios.get = origGet; });

describe('the header', () => {
  test('login-customer-id is sent only when a manager is given, and only as digits', () => {
    assert.equal(googleAdsHeaders('t')['login-customer-id'], undefined);
    assert.equal(googleAdsHeaders('t', null)['login-customer-id'], undefined);
    assert.equal(googleAdsHeaders('t', '')['login-customer-id'], undefined);
    assert.equal(googleAdsHeaders('t', '111-222-3333')['login-customer-id'], '1112223333');
    assert.equal(googleAdsHeaders('t', 1112223333)['login-customer-id'], '1112223333');
    assert.equal(googleAdsHeaders('t', '111').Authorization, 'Bearer t');
  });
});

// A stand-in for Google: the login opens manager 1112223333 directly (and the direct client 4445556666); under the manager sit two clients, one sub-manager and one cancelled client.
const installGoogle = ({ managerClients } = {}) => {
  const calls = [];
  axios.post = async (url, body, opts = {}) => {
    const u = String(url);
    calls.push({ url: u, query: body?.query, login: opts.headers?.['login-customer-id'] });
    if (u.includes('oauth2.googleapis.com/token')) return { data: { access_token: 'tok', refresh_token: 'refresh-1' } };
    const customer = (u.match(/customers\/(\d+)\/googleAds:search/) || [])[1];
    if (/FROM customer_client/.test(body?.query || '')) {
      if (customer !== '1112223333' || opts.headers?.['login-customer-id'] !== '1112223333') { const e = new Error('USER_PERMISSION_DENIED'); e.response = { status: 403, data: { error: { message: 'USER_PERMISSION_DENIED' } } }; throw e; }
      return { data: { results: managerClients || [
        { customerClient: { id: '7770000001', descriptiveName: 'Client One', currencyCode: 'INR', timeZone: 'Asia/Calcutta', manager: false, status: 'ENABLED' } },
        { customerClient: { id: '7770000002', descriptiveName: 'Client Two', currencyCode: 'USD', timeZone: 'America/New_York', manager: false, status: 'ENABLED' } },
        { customerClient: { id: '7770000003', descriptiveName: 'Sub manager', currencyCode: 'USD', timeZone: 'UTC', manager: true, status: 'ENABLED' } },
        { customerClient: { id: '7770000004', descriptiveName: 'Cancelled', currencyCode: 'USD', timeZone: 'UTC', manager: false, status: 'CANCELED' } },
        { customerClient: { id: '4445556666', descriptiveName: 'Direct client again', currencyCode: 'USD', timeZone: 'UTC', manager: false, status: 'ENABLED' } },
      ] } };
    }
    if (/FROM customer LIMIT 1/.test(body?.query || '')) {
      if (customer === '1112223333') return { data: { results: [{ customer: { descriptiveName: 'The Manager', currencyCode: 'USD', timeZone: 'UTC', manager: true } }] } };
      if (customer === '4445556666') return { data: { results: [{ customer: { descriptiveName: 'Direct client', currencyCode: 'USD', timeZone: 'UTC', manager: false } }] } };
    }
    throw new Error(`unexpected request ${u}`);
  };
  axios.get = async (url) => {
    if (String(url).endsWith('customers:listAccessibleCustomers')) return { data: { resourceNames: ['customers/1112223333', 'customers/4445556666'] } };
    throw new Error(`unexpected GET ${url}`);
  };
  return calls;
};

describe('connecting a login that opens a manager account', () => {
  test('the clients under the manager are connected, each remembering the manager it is reached through; direct accounts need none', async () => {
    const ws = await h.makeWorkspace();
    const calls = installGoogle();
    const state = await signState({ organizationId: ws.org, userId: ws.owner.id });
    const connected = await googleAds.handleCallback('code', state);
    const byId = Object.fromEntries(connected.map((a) => [a.googleCustomerId, a]));

    assert.deepEqual(Object.keys(byId).sort(), ['1112223333', '4445556666', '7770000001', '7770000002'], 'the sub-manager and the cancelled client are not connected; the direct client is not duplicated');
    assert.equal(byId['7770000001'].loginCustomerId, '1112223333');
    assert.equal(byId['7770000002'].loginCustomerId, '1112223333');
    assert.equal(byId['7770000001'].currencyCode, 'INR');
    assert.equal(byId['7770000001'].timeZone, 'Asia/Calcutta');
    assert.equal(byId['4445556666'].loginCustomerId, null, 'an account opened directly sends no manager');
    assert.equal(byId['1112223333'].loginCustomerId, null);

    const clientQuery = calls.find((c) => /FROM customer_client/.test(c.query || ''));
    assert.equal(clientQuery.login, '1112223333', 'the clients are listed AS the manager');
    for (const c of calls.filter((x) => /FROM customer LIMIT 1/.test(x.query || ''))) assert.equal(c.login, undefined, 'a direct lookup sends no manager');

    const stored = await GoogleAdAccount.unscoped().findOne({ where: { organizationId: ws.org, googleCustomerId: '7770000001' } });
    assert.equal(stored.loginCustomerId, '1112223333', 'kept in the database, not just in memory');
  });

  test('connecting again keeps one row per account and refreshes the manager', async () => {
    const ws = await h.makeWorkspace();
    installGoogle();
    await googleAds.handleCallback('code', await signState({ organizationId: ws.org, userId: ws.owner.id }));
    installGoogle();
    await googleAds.handleCallback('code', await signState({ organizationId: ws.org, userId: ws.owner.id }));
    assert.equal(await GoogleAdAccount.count({ where: { organizationId: ws.org } }), 4);
  });

  test('if listing the manager\'s clients fails, the accounts that can be opened are still connected', async () => {
    const ws = await h.makeWorkspace();
    installGoogle();
    const inner = axios.post;
    axios.post = async (url, body, opts) => { if (/FROM customer_client/.test(body?.query || '')) throw new Error('boom'); return inner(url, body, opts); };
    const connected = await googleAds.handleCallback('code', await signState({ organizationId: ws.org, userId: ws.owner.id }));
    assert.deepEqual(connected.map((a) => a.googleCustomerId).sort(), ['1112223333', '4445556666']);
  });
});

describe('every call for an account reached through a manager carries the header', () => {
  test('the sync sends login-customer-id', async () => {
    const ws = await h.makeWorkspace();
    await GoogleAdAccount.create({ organizationId: ws.org, googleCustomerId: '7770000001', refreshToken: encrypt('r'), connectedByUserId: ws.owner.id, status: 'connected', loginCustomerId: '1112223333' });
    const seen = [];
    axios.post = async (url, body, opts = {}) => {
      if (String(url).includes('oauth2.googleapis.com/token')) return { data: { access_token: 'tok' } };
      seen.push({ url: String(url), login: opts.headers?.['login-customer-id'] });
      return { data: { results: [] } };
    };
    await googleAds.syncNow(ws.org, ws.owner.id).catch(() => {});
    assert.ok(seen.length > 0, 'the sync reached Google');
    for (const s of seen) assert.equal(s.login, '1112223333', s.url);
  });
});
