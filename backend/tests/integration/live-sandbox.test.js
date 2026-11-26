// The live sandbox check (scripts/live-sandbox-check.js) is run by hand against a REAL Meta sandbox / Google test account. These tests prove, against the fakes, that it does
// what it promises: refuses to run unless told it is a test account, only reads without --go, creates one paused campaign through the platform's own approval code, verifies it,
// and ALWAYS cleans up - including when Meta or Google refuse a step or the answer is lost. They cannot prove Meta and Google accept the requests; only the real run does.
const h = require('../helpers/db');
const fakeMeta = require('../helpers/fakeMeta');
const fakeGoogle = require('../helpers/fakeGoogle');
const { test, describe, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const { encrypt } = require('../../src/utils/tokenEncryption.util');
const live = require('../../scripts/lib/liveSandbox');

after(() => h.sequelize.close());
let meta = null; let gg = null;
afterEach(() => { if (meta) meta.restore(); if (gg) gg.restore(); meta = null; gg = null; });

const OK_META = (acct) => ({ LIVE_SANDBOX_CONFIRM: live.CONFIRM, LIVE_SANDBOX_META_ACCOUNT_IDS: acct, NODE_ENV: 'test' });
const OK_GOOGLE = { LIVE_SANDBOX_CONFIRM: live.CONFIRM, LIVE_SANDBOX_GOOGLE_CUSTOMER_IDS: '123-456-7890', NODE_ENV: 'test' };
const step = (r, name) => r.steps.find((s) => s.step === name);

describe('the safety gates', () => {
  test('nothing runs without the confirmation, the allow-list and a non-production environment', () => {
    assert.deepEqual(live.gates({ platform: 'meta', accountKey: 'act_1', env: OK_META('1') }), []);
    assert.match(live.gates({ platform: 'meta', accountKey: 'act_1', env: { ...OK_META('1'), LIVE_SANDBOX_CONFIRM: 'yes' } }).join(' '), /LIVE_SANDBOX_CONFIRM/);
    assert.match(live.gates({ platform: 'meta', accountKey: 'act_1', env: { NODE_ENV: 'test', LIVE_SANDBOX_CONFIRM: live.CONFIRM } }).join(' '), /LIVE_SANDBOX_META_ACCOUNT_IDS/);
    assert.match(live.gates({ platform: 'meta', accountKey: 'act_2', env: OK_META('1') }).join(' '), /not in LIVE_SANDBOX_META_ACCOUNT_IDS/);
    assert.match(live.gates({ platform: 'meta', accountKey: 'act_1', env: { ...OK_META('1'), NODE_ENV: 'production' } }).join(' '), /production/);
    assert.deepEqual(live.gates({ platform: 'meta', accountKey: 'act_1', env: { ...OK_META('1'), NODE_ENV: 'production', LIVE_SANDBOX_ALLOW_PRODUCTION: 'yes' } }), []);
    // ids are compared by digits, so act_ prefixes and dashes do not matter, but a different account never matches
    assert.deepEqual(live.gates({ platform: 'google', accountKey: '1234567890', env: OK_GOOGLE }), []);
    assert.match(live.gates({ platform: 'google', accountKey: '9999999999', env: OK_GOOGLE }).join(' '), /not in LIVE_SANDBOX_GOOGLE_CUSTOMER_IDS/);
  });
});

describe('the spend guard', () => {
  const meta = (extra) => ({ url: 'https://graph.facebook.com/v25.0/act_1/campaigns', method: 'post', ...extra });
  test('refuses anything that could start delivery, and nothing else', () => {
    assert.match(live.spendProblem(meta({ params: { status: 'ACTIVE' } })), /ACTIVE/);
    assert.match(live.spendProblem(meta({ data: { status: 'active' } })), /ACTIVE/);
    assert.match(live.spendProblem(meta({ data: JSON.stringify({ status: 'ACTIVE' }) })), /ACTIVE/);
    assert.match(live.spendProblem(meta({ data: 'name=x&status=ACTIVE' })), /ACTIVE/);
    assert.match(live.spendProblem(meta({ data: new URLSearchParams({ status: 'ACTIVE' }) })), /ACTIVE/);
    assert.equal(live.spendProblem(meta({ params: { status: 'PAUSED' } })), null);
    assert.equal(live.spendProblem({ url: 'https://graph.facebook.com/v25.0/123', method: 'get', params: { status: 'ACTIVE' } }), null, 'a read is never refused');
    const g = (operations, path = 'campaigns') => ({ url: `https://googleads.googleapis.com/v21/customers/1/${path}:mutate`, method: 'post', data: { operations } });
    assert.match(live.spendProblem(g([{ create: { name: 'x', status: 'ENABLED' } }])), /not created PAUSED/);
    assert.match(live.spendProblem(g([{ create: { name: 'x' } }])), /not created PAUSED/);
    assert.match(live.spendProblem(g([{ update: { status: 'ENABLED' } }])), /ENABLE/);
    assert.equal(live.spendProblem(g([{ create: { name: 'x', status: 'PAUSED' } }])), null);
    assert.equal(live.spendProblem(g([{ remove: 'customers/1/campaigns/2' }])), null, 'removing the test campaign is allowed');
    assert.equal(live.spendProblem(g([{ create: { name: 'group', campaign: 'c' } }], 'adGroups')), null);
    const pmax = (status) => ({ url: 'https://googleads.googleapis.com/v21/customers/1/googleAds:mutate', method: 'post', data: { mutateOperations: [{ campaignOperation: { create: { name: 'p', status, advertisingChannelType: 'PERFORMANCE_MAX' } } }] } });
    assert.match(live.spendProblem(pmax('ENABLED')), /PAUSED/);
    assert.equal(live.spendProblem(pmax('PAUSED')), null);
  });

  test('installed on the real HTTP client, it stops the request before it is sent', async () => {
    live.installGuard(); live.installGuard(); // idempotent
    let sent = 0;
    const adapter = async (config) => { sent += 1; return { data: {}, status: 200, statusText: 'OK', headers: {}, config }; };
    await assert.rejects(() => axios.post('https://graph.facebook.com/v25.0/act_1/campaigns', null, { params: { status: 'ACTIVE' }, adapter }), /SPEND GUARD/);
    assert.equal(sent, 0);
    await axios.post('https://graph.facebook.com/v25.0/act_1/campaigns', null, { params: { status: 'PAUSED' }, adapter });
    assert.equal(sent, 1);
  });

  test('Meta\'s own error title and message are reported, not only "Invalid parameter"', () => {
    const d = live.metaErrorDetail('https://graph.facebook.com/v25.0/act_1/adsets?x=1', { error: { message: 'Invalid parameter', code: 100, error_subcode: 1885272, error_user_title: 'Budget Too Low', error_user_msg: 'The minimum budget is 90.', fbtrace_id: 'AbC' } });
    assert.match(d, /\/v25\.0\/act_1\/adsets/);
    assert.match(d, /100\/1885272/);
    assert.match(d, /Budget Too Low/);
    assert.match(d, /minimum budget is 90/);
    assert.doesNotMatch(d, /access_token/);
    assert.equal(live.metaErrorDetail('u', {}), '');
  });

  test('the sandbox Page stand-in answers only the allow-listed account\'s promote_pages read, and can be removed', async () => {
    let sent = 0;
    const adapter = async (config) => { sent += 1; return { data: { data: [] }, status: 200, statusText: 'OK', headers: {}, config }; };
    const remove = live.installPageStandIn({ metaAdAccountId: 'act_111', pagePlatformId: '999' });
    try {
      const mine = await axios.get('https://graph.facebook.com/v25.0/act_111/promote_pages', { params: { fields: 'id' }, adapter });
      assert.deepEqual(mine.data.data, [{ id: '999' }]);
      assert.equal(sent, 0, 'answered locally, nothing sent');
      const other = await axios.get('https://graph.facebook.com/v25.0/act_222/promote_pages', { params: { fields: 'id' }, adapter });
      assert.deepEqual(other.data.data, [], 'another account is not touched');
      const campaigns = await axios.get('https://graph.facebook.com/v25.0/act_111/campaigns', { adapter });
      assert.deepEqual(campaigns.data.data, [], 'other requests for the same account are not touched');
      assert.equal(sent, 2);
    } finally { remove(); }
    const after = await axios.get('https://graph.facebook.com/v25.0/act_111/promote_pages', { adapter });
    assert.deepEqual(after.data.data, [], 'removed: back to what Meta says');
  });
});

// ---- Meta -------------------------------------------------------------------------------------------------------------------------------------------------------------
const metaWorld = async ({ website = 'https://shop.example.com' } = {}) => {
  const ws = await h.makeWorkspace();
  await h.sequelize.query('UPDATE organizations SET website = ? WHERE id = ?', { replacements: [website, ws.org] });
  const basics = await h.makeMetaBasics(ws.org, ws.owner.id);
  await h.models.Creative.destroy({ where: { id: basics.creative } });
  meta = fakeMeta.create({ eligiblePages: [basics.pagePlatformId] });
  const run = (over = {}) => live.runMeta({ orgId: ws.org, userId: ws.owner.id, adAccountId: basics.acct, pageId: basics.page, imageUrl: 'https://img.example.test/live.png', budget: 5, go: true, env: OK_META(basics.metaAccountId), ...over });
  const rows = async () => ({ drafts: await h.models.CampaignDraft.count({ where: { organizationId: ws.org } }), creatives: await h.models.Creative.count({ where: { organizationId: ws.org } }), profiles: await h.models.CreativeAssetProfile.count({ where: { organizationId: ws.org } }) });
  return { ws, basics, run, rows };
};

describe('Meta live check, run against the fake', () => {
  test('--go: creates one paused campaign through the platform, reads it back, deletes it, leaves nothing behind', async () => {
    const w = await metaWorld(); const r = await w.run();
    assert.ok(r.ok(), live.format(r));
    for (const name of ['Safety checks', 'Meta accepts the stored access token', 'Workspace has a website', 'Facebook Page is connected', 'Draft prepared', 'Create through the platform\'s approval code', 'Campaign read back and PAUSED', 'Ad set read back and PAUSED', 'Ad read back and PAUSED', 'Cleanup: campaign deleted on Meta', 'Cleanup: draft rows removed']) assert.ok(step(r, name)?.ok, `missing or failed: ${name}\n${live.format(r)}`);
    assert.equal(meta.counts().campaigns, 1);
    assert.equal(meta.live('campaigns'), 0, 'the campaign was deleted');
    assert.equal(meta.live('adsets'), 0); assert.equal(meta.live('ads'), 0);
    meta.assertAllPaused();
    assert.deepEqual(await w.rows(), { drafts: 0, creatives: 0, profiles: 0 });
    assert.equal(meta.state.posts.filter((p) => String(p.params?.status || '').toUpperCase() === 'ACTIVE').length, 0);
  });

  test('without --go it only reads: nothing is created and nothing is written to the database', async () => {
    const w = await metaWorld(); const r = await w.run({ go: false });
    assert.ok(r.ok(), live.format(r)); assert.ok(step(r, 'Dry run'));
    assert.equal(meta.state.posts.length, 0); assert.equal(meta.counts().campaigns, 0);
    assert.deepEqual(await w.rows(), { drafts: 0, creatives: 0, profiles: 0 });
  });

  test('an account that is not on the allow-list is refused before a single request is made', async () => {
    const w = await metaWorld(); const r = await w.run({ env: OK_META('999') });
    assert.ok(!r.ok()); assert.match(step(r, 'Safety checks').detail, /not in LIVE_SANDBOX_META_ACCOUNT_IDS/);
    assert.equal(meta.state.gets.length, 0); assert.equal(meta.state.posts.length, 0);
    const r2 = await w.run({ env: { ...OK_META(w.basics.metaAccountId), LIVE_SANDBOX_CONFIRM: '' } });
    assert.ok(!r2.ok()); assert.equal(meta.state.gets.length, 0);
  });

  test('a workspace with no website is stopped with a plain message, before anything is created', async () => {
    const w = await metaWorld({ website: null }); const r = await w.run();
    assert.ok(!r.ok()); assert.match(step(r, 'Workspace has a website').detail, /no website/i);
    assert.equal(meta.state.posts.length, 0);
  });

  test('Meta refusing the campaign is reported as a failure, and the draft rows are still removed', async () => {
    const w = await metaWorld(); meta.failAt(1, 'rejected');
    const r = await w.run();
    assert.ok(!r.ok()); assert.match(step(r, 'Create through the platform\'s approval code').detail, /Meta rejected/);
    assert.equal(meta.live('campaigns'), 0);
    assert.deepEqual(await w.rows(), { drafts: 0, creatives: 0, profiles: 0 });
    assert.ok(step(r, 'Cleanup: draft rows removed').ok);
  });

  test('a lost answer after Meta created the campaign: the campaign is found by name and still deleted', async () => {
    const w = await metaWorld(); meta.failAt(1, 'lost-response');
    const r = await w.run();
    assert.ok(!r.ok());
    assert.equal(meta.counts().campaigns, 1, 'Meta really did create it');
    assert.equal(meta.live('campaigns'), 0, 'and the check removed it');
    assert.ok(step(r, 'Cleanup: found a campaign created by a lost answer')?.ok, live.format(r));
    assert.deepEqual(await w.rows(), { drafts: 0, creatives: 0, profiles: 0 });
  });

  test('a token Meta does not accept stops the run at the first read', async () => {
    const w = await metaWorld();
    const realGet = axios.get;
    axios.get = async (url, o) => { if (/act_/.test(url) && !/\/(campaigns|adsets|ads)/.test(url)) { const e = new Error('bad token'); e.response = { data: { error: { message: 'Invalid OAuth access token.' } } }; throw e; } return realGet(url, o); };
    try { const r = await w.run(); assert.ok(!r.ok()); assert.match(step(r, 'Meta accepts the stored access token').detail, /Invalid OAuth/); assert.equal(meta.state.posts.length, 0); } finally { axios.get = realGet; meta.restore(); meta = null; }
  });
});

// ---- Google -----------------------------------------------------------------------------------------------------------------------------------------------------------
const googleWorld = async () => {
  const ws = await h.makeWorkspace();
  await h.sequelize.query("UPDATE organizations SET country = 'India' WHERE id = ?", { replacements: [ws.org] });
  const acct = await h.row('google_ad_accounts', { organization_id: ws.org, connected_by_user_id: ws.owner.id, status: 'connected', google_customer_id: '1234567890', refresh_token: encrypt('refresh'), currency_code: 'INR' });
  gg = fakeGoogle.create();
  const run = (over = {}) => live.runGoogle({ orgId: ws.org, userId: ws.owner.id, adAccountId: acct, finalUrl: 'https://shop.example.com/', budget: 5, go: true, env: OK_GOOGLE, ...over });
  const drafts = () => h.models.GoogleCampaignDraft.count({ where: { organizationId: ws.org } });
  return { ws, acct, run, drafts };
};

describe('Google live check, run against the fake', () => {
  test('--go: creates one paused Search campaign through the platform, reads it back, removes it, leaves nothing behind', async () => {
    const w = await googleWorld(); const r = await w.run();
    assert.ok(r.ok(), live.format(r));
    for (const name of ['Safety checks', 'Google accepts the stored refresh token', 'Google reports this as a TEST account', 'Draft prepared', 'Create through the platform\'s approval code', 'Campaign read back and PAUSED', 'Ad created', 'Cleanup: campaign removed on Google', 'Cleanup: draft rows removed']) assert.ok(step(r, name)?.ok, `missing or failed: ${name}\n${live.format(r)}`);
    assert.equal(gg.account.count('campaigns'), 0, 'removed');
    assert.equal(gg.account.objects.filter((o) => o.path === 'campaigns').length, 1, 'but it was created');
    gg.account.assertAllPaused();
    assert.equal(await w.drafts(), 0);
  });

  test('an account reached through a manager sends the manager on every Google call, including the creation the platform makes', async () => {
    const w = await googleWorld();
    await h.sequelize.query('UPDATE google_ad_accounts SET login_customer_id = ? WHERE id = ?', { replacements: ['1112223333', w.acct] });
    const inner = axios.post; const seen = [];
    axios.post = async (url, body, opts = {}) => { if (String(url).includes('googleads.googleapis.com')) seen.push({ url: String(url), login: opts.headers?.['login-customer-id'] }); return inner(url, body, opts); };
    try {
      const r = await w.run();
      assert.ok(r.ok(), live.format(r));
    } finally { axios.post = inner; }
    assert.ok(seen.some((x) => /campaigns:mutate$/.test(x.url) || /googleAds:mutate$/.test(x.url)), 'a creation request was sent');
    for (const x of seen) assert.equal(x.login, '1112223333', x.url);
  });

  test('an account Google does not report as a test account is refused, and nothing is created', async () => {
    const w = await googleWorld(); gg.sandbox.testAccount = false;
    const r = await w.run();
    assert.ok(!r.ok()); assert.equal(step(r, 'Google reports this as a TEST account').ok, false);
    assert.equal(gg.account.mutations.length, 0); assert.equal(await w.drafts(), 0);
  });

  test('without --go it only reads', async () => {
    const w = await googleWorld(); const r = await w.run({ go: false });
    assert.ok(r.ok(), live.format(r)); assert.ok(step(r, 'Dry run'));
    assert.equal(gg.account.mutations.length, 0); assert.equal(await w.drafts(), 0);
  });

  test('an account that is not on the allow-list is refused before any request is made', async () => {
    const w = await googleWorld(); const r = await w.run({ env: { ...OK_GOOGLE, LIVE_SANDBOX_GOOGLE_CUSTOMER_IDS: '5555555555' } });
    assert.ok(!r.ok()); assert.match(step(r, 'Safety checks').detail, /not in LIVE_SANDBOX_GOOGLE_CUSTOMER_IDS/);
    assert.equal(gg.account.mutations.length, 0);
  });

  test('Google refusing a step is reported as a failure, and what was made is removed', async () => {
    const w = await googleWorld(); gg.account.failAt('adGroups', 1, 'rejected');
    const r = await w.run();
    assert.ok(!r.ok()); assert.match(step(r, 'Create through the platform\'s approval code').detail, /Google rejected/);
    assert.equal(gg.account.count('campaigns'), 0, 'the half-built campaign is removed');
    assert.equal(await w.drafts(), 0);
  });

  test('a lost answer after Google created the campaign: it is found by name and still removed', async () => {
    const w = await googleWorld(); gg.account.failAt('campaigns', 1, 'lost-response');
    const r = await w.run();
    assert.ok(!r.ok());
    assert.equal(gg.account.objects.filter((o) => o.path === 'campaigns').length, 1);
    assert.equal(gg.account.count('campaigns'), 0, 'and the check removed it');
    assert.equal(await w.drafts(), 0);
  });
});

// ---- registering a sandbox account Meta did not list ---------------------------------------------------------------------------------------------------------------
describe('registering a Meta sandbox account by hand', () => {
  const setup = async () => {
    const ws = await h.makeWorkspace();
    const basics = await h.makeMetaBasics(ws.org, ws.owner.id); // the login already connected (a real-looking ad account)
    meta = fakeMeta.create({ eligiblePages: [basics.pagePlatformId] });
    const sandbox = `act_${Date.now()}${Math.floor(Math.random() * 90 + 10)}`;
    const run = (over = {}) => live.registerMetaSandbox({ orgId: ws.org, userId: ws.owner.id, sandboxAccountId: sandbox, go: true, env: OK_META(sandbox), ...over });
    const rows = () => h.models.MetaAdAccount.unscoped().findAll({ where: { organizationId: ws.org }, order: [['id', 'ASC']] });
    return { ws, basics, sandbox, run, rows };
  };

  test('--go saves one ad account row that reuses the connected login, and creates nothing on Meta', async () => {
    const w = await setup(); const r = await w.run();
    assert.ok(r.ok(), live.format(r));
    const rows = await w.rows();
    assert.equal(rows.length, 2);
    assert.equal(rows[1].metaAdAccountId, w.sandbox);
    assert.equal(rows[1].accessToken, rows[0].accessToken, 'the same saved login, not a new secret');
    assert.equal(rows[1].status, 'connected');
    assert.equal(meta.state.posts.length, 0, 'nothing was created or changed on Meta');
    // once saved, the live check itself accepts it (website, Page, token read all pass; a dry run creates nothing)
    await h.sequelize.query('UPDATE organizations SET website = ? WHERE id = ?', { replacements: ['https://shop.example.com', w.ws.org] });
    const dry = await live.runMeta({ orgId: w.ws.org, userId: w.ws.owner.id, adAccountId: rows[1].id, pageId: w.basics.page, imageUrl: 'https://img.example.test/x.png', budget: 5, go: false, env: OK_META(w.sandbox) });
    assert.ok(dry.ok(), live.format(dry));
  });

  test('without --go it only reads, and running it twice does not make a second row', async () => {
    const w = await setup();
    const dry = await w.run({ go: false });
    assert.ok(dry.ok()); assert.ok(step(dry, 'Dry run')); assert.equal((await w.rows()).length, 1);
    await w.run(); await w.run();
    assert.equal((await w.rows()).length, 2);
  });

  test('an account that is not on the allow-list is refused before any request', async () => {
    const w = await setup(); const r = await w.run({ env: OK_META('999') });
    assert.ok(!r.ok()); assert.match(step(r, 'Safety checks').detail, /not in LIVE_SANDBOX_META_ACCOUNT_IDS/);
    assert.equal(meta.state.gets.length, 0); assert.equal((await w.rows()).length, 1);
  });

  test('with no connected Meta login in the workspace it says what to do first', async () => {
    const ws = await h.makeWorkspace(); meta = fakeMeta.create();
    const r = await live.registerMetaSandbox({ orgId: ws.org, userId: ws.owner.id, sandboxAccountId: 'act_5550001', go: true, env: OK_META('act_5550001') });
    assert.ok(!r.ok()); assert.match(r.steps.at(-1).detail, /Connect Meta Ads/);
  });

  test('a token you supply (Graph API Explorer) is used instead of the saved login, and is saved encrypted', async () => {
    const w = await setup(); const { decrypt } = require('../../src/utils/tokenEncryption.util');
    const seen = []; const realGet = axios.get;
    axios.get = async (url, o) => { if (String(url).endsWith(w.sandbox)) seen.push(o.params.access_token); return realGet(url, o); };
    try {
      const r = await w.run({ token: 'explorer-token-123' });
      assert.ok(r.ok(), live.format(r)); assert.deepEqual(seen, ['explorer-token-123'], 'Meta was asked with the supplied token, not the saved one');
      const row = (await w.rows())[1];
      assert.notEqual(row.accessToken, 'explorer-token-123', 'stored encrypted'); assert.equal(decrypt(row.accessToken), 'explorer-token-123');
      assert.ok(!live.format(r).includes('explorer-token-123'), 'the token is never printed');
    } finally { axios.get = realGet; meta.restore(); meta = null; }
  });

  test('a supplied token works even when the workspace has no connected Meta login yet', async () => {
    const ws = await h.makeWorkspace(); meta = fakeMeta.create();
    const r = await live.registerMetaSandbox({ orgId: ws.org, userId: ws.owner.id, sandboxAccountId: 'act_5550002', token: 't', go: true, env: OK_META('act_5550002') });
    assert.ok(r.ok(), live.format(r));
    assert.equal(await h.models.MetaAdAccount.unscoped().count({ where: { organizationId: ws.org, metaAdAccountId: 'act_5550002' } }), 1);
  });

  test('a login Meta will not let read the account is reported, and nothing is saved', async () => {
    const w = await setup(); const realGet = axios.get;
    axios.get = async (url, o) => { if (String(url).endsWith(w.sandbox)) { const e = new Error('no'); e.response = { data: { error: { message: '(#200) No permission to access this ad account.' } } }; throw e; } return realGet(url, o); };
    try { const r = await w.run(); assert.ok(!r.ok()); assert.match(step(r, 'Meta lets this login read the sandbox account').detail, /No permission/); assert.equal((await w.rows()).length, 1); } finally { axios.get = realGet; meta.restore(); meta = null; }
  });
});
