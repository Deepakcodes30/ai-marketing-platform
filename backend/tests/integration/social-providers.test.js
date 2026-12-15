const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const env = require('../../src/config/env');
const { encrypt, decrypt } = require('../../src/utils/tokenEncryption.util');
const { signState } = require('../../src/utils/oauthState.util');
const platforms = require('../../src/services/social/platforms');
const connectors = require('../../src/services/social/connectors');
const { graphBaseFor } = require('../../src/services/social/graphBase');
const accountService = require('../../src/services/socialAccount.service');
const postService = require('../../src/services/socialPost.service');
const growth = require('../../src/services/socialGrowth.service');

const { SocialAccount, SocialPost, SocialAccountSnapshot } = h.models;
const real = { get: axios.get, post: axios.post, log: console.log, error: console.error };
const savedMeta = { appId: env.meta.appId, appSecret: env.meta.appSecret, ig: { ...env.meta.instagramLogin } };

// Every Graph/Instagram call the code makes is recorded here and answered by `answer(url, params)`.
let calls;
const fake = (answer) => {
  calls = [];
  axios.get = async (url, opts = {}) => { calls.push({ method: 'get', url, params: opts.params }); return { data: await answer(url, opts.params || {}, 'get') }; };
  axios.post = async (url, body, opts = {}) => { calls.push({ method: 'post', url, body, params: opts.params }); return { data: await answer(url, opts.params || {}, 'post', body) }; };
};
const configure = () => {
  env.meta.appId = 'meta-app'; env.meta.appSecret = 'meta-secret';
  env.meta.instagramLogin = { appId: 'ig-app', appSecret: 'ig-secret', redirectUri: 'http://localhost:5050/api/v1/social-accounts/callback/instagram' };
};

after(() => h.sequelize.close());
afterEach(() => {
  axios.get = real.get; axios.post = real.post; console.log = real.log; console.error = real.error;
  env.meta.appId = savedMeta.appId; env.meta.appSecret = savedMeta.appSecret; env.meta.instagramLogin = { ...savedMeta.ig };
});

const realFetch = (url) => fetch(url, { redirect: 'manual' });
const stateFor = (ws, provider) => signState({ organizationId: ws.org, userId: ws.owner.id, ...(provider ? { provider } : {}) });

describe('platform registry: what the app can act on', () => {
  test('Facebook and Instagram are registered, each with its capabilities', () => {
    assert.deepEqual(platforms.list().map((a) => a.platform).sort(), ['facebook', 'instagram']);
    for (const p of ['facebook', 'instagram']) for (const c of ['publish', 'followers', 'inbox', 'importPosts', 'insights']) assert.equal(platforms.supports(p, c), true, `${p} ${c}`);
    assert.equal(platforms.get('instagram').requiresMedia, true);
    assert.equal(platforms.get('facebook').requiresMedia, false);
  });
  test('a platform with no adapter supports nothing and never throws', () => {
    assert.equal(platforms.get('tiktok'), null);
    assert.equal(platforms.supports('tiktok', 'publish'), false);
  });
  test('a bad adapter is refused with a clear reason', () => {
    assert.throws(() => platforms.register({ platform: 'Bad Name', label: 'x', capabilities: {} }), /lowercase/);
    assert.throws(() => platforms.register({ platform: 'nolabel', capabilities: {} }), /label/);
    assert.throws(() => platforms.register({ platform: 'nocaps', label: 'x' }), /capabilities/);
    assert.throws(() => platforms.register({ platform: 'liar', label: 'x', capabilities: { publish: true } }), /no publish\(\) function/);
    assert.throws(() => platforms.register({ platform: 'liar2', label: 'x', capabilities: { followers: true } }), /no fetchFollowers\(\) function/);
    assert.throws(() => platforms.register(require('../../src/services/social/platforms/facebook')), /already registered/);
  });
});

describe('connector registry: the ways to connect', () => {
  test('Meta (Facebook Pages) and Instagram (directly) are registered', () => {
    assert.deepEqual(connectors.list().map((c) => c.id), ['meta', 'instagram']);
    assert.equal(connectors.get('instagram').connectionMethod, 'instagram_login');
    assert.equal(connectors.get('meta').connectionMethod, 'facebook_login');
  });
  test('a bad connector is refused', () => {
    assert.throws(() => connectors.register({ id: 'BAD' }), /lowercase/);
    assert.throws(() => connectors.register({ id: 'x1', label: 'X', description: 'd', requirements: 'r', platforms: ['x'], isConfigured() {}, authUrl() {} }), /exchange\(\)/);
    assert.throws(() => connectors.register({ id: 'meta', label: 'X', description: 'd', requirements: 'r', platforms: ['x'], isConfigured() {}, authUrl() {}, exchange() {} }), /already registered/);
  });
  test('a connector counts as configured only when its keys are set', () => {
    assert.equal(connectors.get('instagram').isConfigured(), false);
    configure();
    assert.equal(connectors.get('instagram').isConfigured(), true);
    assert.equal(connectors.get('meta').isConfigured(), true);
    env.meta.instagramLogin = { ...env.meta.instagramLogin, appSecret: undefined };
    assert.equal(connectors.get('instagram').isConfigured(), false);
  });
});

describe('which Graph host an account uses', () => {
  test('Facebook-login accounts use graph.facebook.com; a directly connected Instagram account uses graph.instagram.com', () => {
    assert.match(graphBaseFor({ connectionMethod: 'facebook_login' }), /^https:\/\/graph\.facebook\.com\/v/);
    assert.match(graphBaseFor({}), /^https:\/\/graph\.facebook\.com\/v/);
    assert.match(graphBaseFor(null), /^https:\/\/graph\.facebook\.com\/v/);
    assert.match(graphBaseFor({ connectionMethod: 'instagram_login' }), /^https:\/\/graph\.instagram\.com\/v/);
  });
});

describe('connect options and addresses', () => {
  let ws; let viewer;
  before(async () => { ws = await h.makeWorkspace(); viewer = await ws.withRole('viewer'); });

  test('providers lists each option with whether the server has its keys', async () => {
    let list = await accountService.listProviders(ws.org, ws.owner.id);
    assert.deepEqual(list.map((p) => [p.id, p.configured]), [['meta', false], ['instagram', false]]);
    configure();
    list = await accountService.listProviders(ws.org, ws.owner.id);
    assert.deepEqual(list.map((p) => [p.id, p.configured]), [['meta', true], ['instagram', true]]);
    assert.deepEqual(list[1].platforms, [{ id: 'instagram', label: 'Instagram' }]);
    assert.ok(list[0].description && list[0].requirements);
  });
  test('the Instagram address goes to Instagram with only its own permissions and a state naming Instagram', async () => {
    configure();
    const url = new URL(await accountService.buildAuthUrl(ws.org, ws.owner.id, 'instagram'));
    assert.equal(url.origin + url.pathname, 'https://www.instagram.com/oauth/authorize');
    assert.equal(url.searchParams.get('client_id'), 'ig-app');
    assert.equal(url.searchParams.get('response_type'), 'code');
    assert.equal(url.searchParams.get('scope'), 'instagram_business_basic,instagram_business_content_publish,instagram_business_manage_comments,instagram_business_manage_messages');
    assert.match(url.searchParams.get('redirect_uri'), /\/social-accounts\/callback\/instagram$/);
    const payload = JSON.parse(Buffer.from(url.searchParams.get('state').split('.')[0], 'base64url').toString());
    assert.equal(payload.provider, 'instagram');
    assert.equal(payload.organizationId, ws.org);
  });
  test('the Facebook address is unchanged: Facebook dialog, Page permissions, a state naming Meta', async () => {
    configure();
    const url = new URL(await accountService.buildAuthUrl(ws.org, ws.owner.id));
    assert.match(url.origin + url.pathname, /^https:\/\/www\.facebook\.com\/v[\d.]+\/dialog\/oauth$/);
    assert.match(url.searchParams.get('scope'), /pages_manage_posts/);
    assert.match(url.searchParams.get('redirect_uri'), /\/social-accounts\/callback\/meta$/);
    assert.equal(JSON.parse(Buffer.from(url.searchParams.get('state').split('.')[0], 'base64url').toString()).provider, 'meta');
  });
  test('an unconfigured option, an unknown option, and a viewer are each refused', async () => {
    await assert.rejects(() => accountService.buildAuthUrl(ws.org, ws.owner.id, 'instagram'), (e) => e.statusCode === 500 && /not set up on this server/.test(e.message));
    await assert.rejects(() => accountService.buildAuthUrl(ws.org, ws.owner.id, 'myspace'), (e) => e.statusCode === 400);
    configure();
    await assert.rejects(() => accountService.buildAuthUrl(ws.org, viewer.id, 'instagram'), (e) => e.statusCode === 403);
  });
  test('over HTTP: providers and connect-url?provider= work, and a stranger gets nothing', async () => {
    configure();
    const srv = await start();
    try {
      const other = await h.makeWorkspace();
      const ok = await srv.call('GET', `/organizations/${ws.org}/social-accounts/providers`, { token: ws.owner.token });
      assert.equal(ok.status, 200);
      assert.deepEqual(ok.json.data.providers.map((p) => p.id), ['meta', 'instagram']);
      const ig = await srv.call('GET', `/organizations/${ws.org}/social-accounts/connect-url?provider=instagram`, { token: ws.owner.token });
      assert.equal(ig.status, 200);
      assert.match(ig.json.data.url, /^https:\/\/www\.instagram\.com\/oauth\/authorize\?/);
      const dflt = await srv.call('GET', `/organizations/${ws.org}/social-accounts/connect-url`, { token: ws.owner.token });
      assert.match(dflt.json.data.url, /facebook\.com/);
      const bad = await srv.call('GET', `/organizations/${ws.org}/social-accounts/connect-url?provider=nope`, { token: ws.owner.token });
      assert.equal(bad.status, 400);
      assert.equal((await srv.call('GET', `/organizations/${ws.org}/social-accounts/providers`, { token: other.owner.token })).status, 404, 'a stranger sees no such workspace');
      assert.equal((await srv.call('GET', `/organizations/${ws.org}/social-accounts/providers`)).status, 401);
    } finally { await srv.close(); }
  });
  test('callbacks: a provider cancel and a bad state go back to the app with the reason, never crash', async () => {
    const srv = await start();
    try {
      const cancel = await fetch(`${srv.base}/api/v1/social-accounts/callback/instagram?error=access_denied&error_description=${encodeURIComponent('User denied')}`, { redirect: 'manual' });
      assert.equal(cancel.status, 302);
      assert.match(cancel.headers.get('location'), /\/settings\/accounts\?view=social&error=User%20denied/);
      const bad = await fetch(`${srv.base}/api/v1/social-accounts/callback/instagram?code=x&state=junk`, { redirect: 'manual' });
      assert.equal(bad.status, 302);
      assert.match(bad.headers.get('location'), /error=/);
      const unknown = await fetch(`${srv.base}/api/v1/social-accounts/callback/myspace?code=x&state=junk`, { redirect: 'manual' });
      assert.equal(unknown.status, 302);
      assert.match(unknown.headers.get('location'), /error=/);
    } finally { await srv.close(); }
  });
});

// What Meta's Graph answers for the Facebook Login flow.
const metaAnswer = ({ pages, igByPage = {} }) => (url, params) => {
  if (/\/oauth\/access_token$/.test(url)) return params.grant_type === 'fb_exchange_token' ? { access_token: 'LONG-USER', expires_in: 5184000 } : { access_token: 'SHORT-USER' };
  if (/\/me\/accounts$/.test(url)) return { data: pages };
  const page = pages.find((p) => url.endsWith(`/${p.id}`));
  if (page) return igByPage[page.id] ? { instagram_business_account: { id: igByPage[page.id].id } } : {};
  const ig = Object.values(igByPage).find((x) => url.endsWith(`/${x.id}`));
  if (ig) return { username: ig.username, profile_picture_url: 'https://pic.example/ig.jpg' };
  throw new Error(`unexpected GET ${url}`);
};

describe('Facebook login: what is connected, and what the person is told', () => {
  test('a Page with a linked Instagram account connects both, as Facebook-login accounts, with the Page token', async () => {
    configure();
    const ws = await h.makeWorkspace();
    fake(metaAnswer({ pages: [{ id: 'PG1', name: 'Shop', access_token: 'PAGE-TOKEN-1' }], igByPage: { PG1: { id: 'IG1', username: 'shop_ig' } } }));
    const r = await accountService.handleCallback('meta', 'code', await stateFor(ws, 'meta'));
    assert.deepEqual(r.connected.map((c) => c.platform).sort(), ['facebook', 'instagram']);
    assert.deepEqual(r.notices, []);
    const rows = await SocialAccount.unscoped().findAll({ where: { organizationId: ws.org } });
    assert.equal(rows.length, 2);
    for (const row of rows) { assert.equal(row.connectionMethod, 'facebook_login'); assert.equal(decrypt(row.accessToken), 'PAGE-TOKEN-1'); assert.notEqual(row.accessToken, 'PAGE-TOKEN-1'); }
  });
  test('a Page with NO linked Instagram connects Facebook and says so, with both ways to fix it', async () => {
    configure();
    const ws = await h.makeWorkspace();
    fake(metaAnswer({ pages: [{ id: 'PG2', name: 'Shop 2', access_token: 'T2' }] }));
    const r = await accountService.handleCallback('meta', 'code', await stateFor(ws, 'meta'));
    assert.deepEqual(r.connected.map((c) => c.platform), ['facebook']);
    assert.equal(r.notices.length, 1);
    assert.match(r.notices[0], /no Instagram account is linked/);
    assert.match(r.notices[0], /Linked accounts/);
    assert.match(r.notices[0], /Connect Instagram/);
  });
  test('without Instagram login set up, the message offers only the Page fix', async () => {
    env.meta.appId = 'meta-app'; env.meta.appSecret = 'meta-secret'; env.meta.instagramLogin = {};
    const ws = await h.makeWorkspace();
    fake(metaAnswer({ pages: [{ id: 'PG3', name: 'Shop 3', access_token: 'T3' }] }));
    const r = await accountService.handleCallback('meta', 'code', await stateFor(ws, 'meta'));
    assert.match(r.notices[0], /Linked accounts/);
    assert.doesNotMatch(r.notices[0], /Connect Instagram/);
  });
  test('no Pages at all is refused, and the message points to connecting Instagram directly', async () => {
    configure();
    const ws = await h.makeWorkspace();
    fake(metaAnswer({ pages: [] }));
    await assert.rejects(async () => accountService.handleCallback('meta', 'code', await stateFor(ws, 'meta')), (e) => e.statusCode === 400 && /Connect Instagram/.test(e.message));
    assert.equal(await SocialAccount.count({ where: { organizationId: ws.org } }), 0);
  });
});

// What Instagram answers for the Instagram Login flow.
const igAnswer = ({ accountType = 'BUSINESS', userId = 'IGU1', wrapped = true, username = 'direct_ig' } = {}) => (url, params, method, body) => {
  if (url === 'https://api.instagram.com/oauth/access_token') { const row = { access_token: 'SHORT-IG', user_id: 'APPSCOPED', permissions: 'instagram_business_basic' }; return wrapped ? { data: [row] } : row; }
  if (url === 'https://graph.instagram.com/access_token') return { access_token: 'LONG-IG', token_type: 'bearer', expires_in: 5183944 };
  if (/^https:\/\/graph\.instagram\.com\/v[\d.]+\/me$/.test(url)) return { id: 'APPSCOPED', user_id: userId, username, account_type: accountType, profile_picture_url: 'https://pic.example/d.jpg' };
  throw new Error(`unexpected ${method} ${url}`);
};

describe('Instagram login: connecting an account with no Facebook Page', () => {
  test('connects the account with a long-lived Instagram token and the right id', async () => {
    configure();
    const ws = await h.makeWorkspace();
    fake(igAnswer());
    const r = await accountService.handleCallback('instagram', 'abc123#_', await stateFor(ws, 'instagram'));
    assert.deepEqual(r.connected, [{ platform: 'instagram', name: 'direct_ig' }]);
    assert.deepEqual(r.notices, []);
    const row = await SocialAccount.unscoped().findOne({ where: { organizationId: ws.org } });
    assert.equal(row.platform, 'instagram');
    assert.equal(row.platformAccountId, 'IGU1', 'the professional account id (user_id), not the app-scoped id');
    assert.equal(row.connectionMethod, 'instagram_login');
    assert.equal(decrypt(row.accessToken), 'LONG-IG');
    assert.ok(row.tokenExpiresAt > new Date(Date.now() + 50 * 86400000));
    assert.equal(row.metadata.accountType, 'BUSINESS');
    assert.equal(row.connectedByUserId, ws.owner.id);
    // the code is sent without the "#_" Instagram appends, as a form body, with the Instagram app's own keys
    const exchange = calls.find((c) => c.url === 'https://api.instagram.com/oauth/access_token');
    const form = new URLSearchParams(exchange.body);
    assert.equal(form.get('code'), 'abc123'); assert.equal(form.get('client_id'), 'ig-app'); assert.equal(form.get('client_secret'), 'ig-secret'); assert.equal(form.get('grant_type'), 'authorization_code');
    const longLived = calls.find((c) => c.url === 'https://graph.instagram.com/access_token');
    assert.equal(longLived.params.grant_type, 'ig_exchange_token'); assert.equal(longLived.params.access_token, 'SHORT-IG');
    // no Facebook host is touched at all
    assert.ok(calls.every((c) => !/graph\.facebook\.com/.test(c.url)));
  });
  test('the older, unwrapped token response is accepted too', async () => {
    configure();
    const ws = await h.makeWorkspace();
    fake(igAnswer({ wrapped: false, userId: 'IGU2', username: 'older_shape', accountType: 'MEDIA_CREATOR' }));
    const r = await accountService.handleCallback('instagram', 'c', await stateFor(ws, 'instagram'));
    assert.deepEqual(r.connected, [{ platform: 'instagram', name: 'older_shape' }]);
  });
  test('a personal account is refused with how to switch it, and nothing is saved', async () => {
    configure();
    const ws = await h.makeWorkspace();
    fake(igAnswer({ accountType: 'PERSONAL' }));
    await assert.rejects(async () => accountService.handleCallback('instagram', 'c', await stateFor(ws, 'instagram')), (e) => e.statusCode === 400 && /personal account/.test(e.message) && /Business or Creator/.test(e.message));
    assert.equal(await SocialAccount.count({ where: { organizationId: ws.org } }), 0);
  });
  test('a missing code or token is refused, not saved as an empty account', async () => {
    configure();
    const ws = await h.makeWorkspace();
    fake(() => ({}));
    await assert.rejects(async () => accountService.handleCallback('instagram', '', await stateFor(ws, 'instagram')), (e) => e.statusCode === 400);
    await assert.rejects(async () => accountService.handleCallback('instagram', 'c', await stateFor(ws, 'instagram')), (e) => e.statusCode === 400);
    assert.equal(await SocialAccount.count({ where: { organizationId: ws.org } }), 0);
  });
  test('the same Instagram account connected both ways is ONE account; the latest way wins', async () => {
    configure();
    const ws = await h.makeWorkspace();
    fake(metaAnswer({ pages: [{ id: 'PGX', name: 'X', access_token: 'PAGE-X' }], igByPage: { PGX: { id: 'IGSAME', username: 'same' } } }));
    await accountService.handleCallback('meta', 'c', await stateFor(ws, 'meta'));
    fake(igAnswer({ userId: 'IGSAME', username: 'same' }));
    await accountService.handleCallback('instagram', 'c', await stateFor(ws, 'instagram'));
    const igRows = await SocialAccount.unscoped().findAll({ where: { organizationId: ws.org, platform: 'instagram' } });
    assert.equal(igRows.length, 1);
    assert.equal(igRows[0].connectionMethod, 'instagram_login');
    assert.equal(decrypt(igRows[0].accessToken), 'LONG-IG');
    assert.equal(await SocialAccount.count({ where: { organizationId: ws.org, platform: 'facebook' } }), 1, 'the Facebook Page is untouched');
  });
  test('a paused account stays reconnectable: connecting again makes it connected', async () => {
    configure();
    const ws = await h.makeWorkspace();
    fake(igAnswer({ userId: 'IGP' }));
    await accountService.handleCallback('instagram', 'c', await stateFor(ws, 'instagram'));
    const row = await SocialAccount.findOne({ where: { organizationId: ws.org } });
    await accountService.pauseAccount(ws.org, ws.owner.id, row.id);
    fake(igAnswer({ userId: 'IGP' }));
    await accountService.handleCallback('instagram', 'c', await stateFor(ws, 'instagram'));
    assert.equal((await SocialAccount.findByPk(row.id)).status, 'connected');
  });
});

describe('a connection attempt must finish where it started', () => {
  test('a state from one connection type is refused at the other, and spends no code', async () => {
    configure();
    const ws = await h.makeWorkspace();
    fake(() => { throw new Error('must not be called'); });
    await assert.rejects(async () => accountService.handleCallback('instagram', 'c', await stateFor(ws, 'meta')), (e) => e.statusCode === 400 && /does not match/.test(e.message));
    await assert.rejects(async () => accountService.handleCallback('meta', 'c', await stateFor(ws, 'instagram')), (e) => e.statusCode === 400);
    assert.equal(calls.length, 0);
  });
  test('a state from before connection types existed (no provider) still means Facebook', async () => {
    configure();
    const ws = await h.makeWorkspace();
    fake(metaAnswer({ pages: [{ id: 'PGL', name: 'Legacy', access_token: 'TL' }] }));
    const r = await accountService.handleCallback('meta', 'c', await stateFor(ws, null));
    assert.equal(r.connected[0].platform, 'facebook');
  });
  test('someone who is no longer a member cannot finish a connection', async () => {
    configure();
    const ws = await h.makeWorkspace();
    const stranger = await h.makeUser();
    fake(() => { throw new Error('must not be called'); });
    const state = await signState({ organizationId: ws.org, userId: stranger.id, provider: 'instagram' });
    await assert.rejects(async () => accountService.handleCallback('instagram', 'c', state), (e) => e.statusCode === 404);
    assert.equal(calls.length, 0);
  });
});

describe('listing keeps every account and says how to reconnect each', () => {
  test('two Pages are two rows; a direct Instagram account reconnects with Instagram', async () => {
    const ws = await h.makeWorkspace();
    const mk = (platform, id, method) => h.row('social_accounts', { organization_id: ws.org, platform, platform_account_id: id, account_name: id, access_token: encrypt('t'), connected_by_user_id: ws.owner.id, status: 'connected', connection_method: method });
    await mk('facebook', 'PA', 'facebook_login'); await mk('facebook', 'PB', 'facebook_login'); await mk('instagram', 'IA', 'instagram_login');
    const list = await accountService.listAccounts(ws.org, ws.owner.id);
    assert.equal(list.length, 3);
    assert.deepEqual(list.map((a) => [a.platformAccountId, a.providerId]).sort(), [['IA', 'instagram'], ['PA', 'meta'], ['PB', 'meta']]);
    for (const a of list) { assert.equal(a.accessToken, undefined); assert.equal(a.refreshToken, undefined); }
  });
});

describe('a directly connected Instagram account works everywhere an Instagram account does', () => {
  const makeIg = async (ws, method) => {
    const id = await h.row('social_accounts', { organization_id: ws.org, platform: 'instagram', platform_account_id: `IG${h.unique()}`, account_name: 'x', access_token: encrypt('IG-TOKEN'), connected_by_user_id: ws.owner.id, status: 'connected', connection_method: method });
    return SocialAccount.unscoped().findByPk(id);
  };
  const makePost = async (ws, account, vals = {}) => {
    const id = await h.row('social_posts', { organization_id: ws.org, social_account_id: account.id, platform: 'instagram', caption: 'hello', media_type: 'image', media_urls: JSON.stringify(['https://img.example/a.png']), status: 'scheduled', approval_status: 'approved', created_by_user_id: ws.owner.id, ...vals });
    return SocialPost.findByPk(id);
  };

  test('publishing goes to graph.instagram.com with the Instagram token', async () => {
    const ws = await h.makeWorkspace();
    const account = await makeIg(ws, 'instagram_login');
    const post = await makePost(ws, account);
    // create the container, check it is ready (Instagram says FINISHED), publish it
    fake((url, params, method) => (method === 'get' ? { status_code: 'FINISHED' } : /\/media$/.test(url) ? { id: 'CONTAINER' } : { id: 'PUBLISHED-1' }));
    await postService.publishNow(ws.org, ws.owner.id, post.id);
    assert.equal((await SocialPost.findByPk(post.id)).platformPostId, 'PUBLISHED-1');
    assert.deepEqual(calls.map((c) => c.method), ['post', 'get', 'post']);
    for (const c of calls) { assert.match(c.url, /^https:\/\/graph\.instagram\.com\/v[\d.]+\//); assert.equal(c.params.access_token, 'IG-TOKEN'); }
    for (const c of calls.filter((x) => x.method === 'post')) assert.match(c.url, new RegExp(`/${account.platformAccountId}/`));
  });
  test('the same publish for a Facebook-login Instagram account still goes to graph.facebook.com', async () => {
    const ws = await h.makeWorkspace();
    const account = await makeIg(ws, 'facebook_login');
    const post = await makePost(ws, account);
    fake((url, params, method) => (method === 'get' ? { status_code: 'FINISHED' } : /\/media$/.test(url) ? { id: 'C' } : { id: 'P' }));
    await postService.publishNow(ws.org, ws.owner.id, post.id);
    for (const c of calls) assert.match(c.url, /^https:\/\/graph\.facebook\.com\//);
  });
  test('Instagram still refuses a post with no media', async () => {
    const ws = await h.makeWorkspace();
    const account = await makeIg(ws, 'instagram_login');
    await assert.rejects(() => postService.createPost(ws.org, ws.owner.id, { socialAccountId: account.id, caption: 'text only' }, []), (e) => e.statusCode === 400 && /require at least one image or a video/.test(e.message));
  });
  test('the daily follower count reads from the account\'s own host', async () => {
    const ws = await h.makeWorkspace();
    const account = await makeIg(ws, 'instagram_login');
    fake(() => ({ followers_count: 321 }));
    const r = await growth.captureSnapshotsNow(ws.org, ws.owner.id);
    assert.equal(r.capturedCount, 1);
    assert.match(calls[0].url, new RegExp(`^https://graph\\.instagram\\.com/v[\\d.]+/${account.platformAccountId}$`));
    assert.equal((await SocialAccountSnapshot.findOne({ where: { socialAccountId: account.id } })).followerCount, 321);
  });
  test('a revoked token (code 190) on a direct account marks it revoked, as it does for any account', async () => {
    const ws = await h.makeWorkspace();
    const account = await makeIg(ws, 'instagram_login');
    const post = await makePost(ws, account);
    fake(() => { const e = new Error('bad token'); e.response = { data: { error: { code: 190, message: 'Invalid OAuth access token' } } }; throw e; });
    console.error = () => {};
    await assert.rejects(() => postService.publishNow(ws.org, ws.owner.id, post.id), (e) => e.statusCode === 502);
    assert.equal((await SocialAccount.findByPk(account.id)).status, 'revoked');
  });
});

describe('adding another platform is one adapter file: a stand-in "tiktok" is published, counted and skipped correctly', () => {
  let ws; let account; let seen;
  before(async () => {
    ws = await h.makeWorkspace();
    seen = [];
    platforms.register({
      platform: 'tiktok', label: 'TikTok',
      capabilities: { publish: true, followers: true, inbox: false, importPosts: false, insights: false },
      requiresMedia: true,
      publish: async (post, acct, token) => { seen.push({ post: post.id, acct: acct.platformAccountId, token }); return 'TT-POST-1'; },
      fetchFollowers: async () => 77,
    });
    account = await SocialAccount.unscoped().findByPk(await h.row('social_accounts', { organization_id: ws.org, platform: 'tiktok', platform_account_id: 'TT1', account_name: 'tt', access_token: encrypt('TT-TOKEN'), connected_by_user_id: ws.owner.id, status: 'connected' }));
  });
  after(() => platforms.unregister('tiktok'));

  test('it publishes through its adapter and records the platform post id', async () => {
    const post = await SocialPost.findByPk(await h.row('social_posts', { organization_id: ws.org, social_account_id: account.id, platform: 'tiktok', caption: 'c', media_type: 'video', media_urls: JSON.stringify(['https://v.example/a.mp4']), status: 'scheduled', approval_status: 'approved', created_by_user_id: ws.owner.id }));
    await postService.publishNow(ws.org, ws.owner.id, post.id);
    assert.equal((await SocialPost.findByPk(post.id)).platformPostId, 'TT-POST-1');
    assert.deepEqual(seen[0], { post: post.id, acct: 'TT1', token: 'TT-TOKEN' });
  });
  test('its media rule is enforced with its own name', async () => {
    await assert.rejects(() => postService.createPost(ws.org, ws.owner.id, { socialAccountId: account.id, caption: 'text only' }, []), (e) => e.statusCode === 400 && /TikTok posts require/.test(e.message));
  });
  test('its followers are counted, and the background jobs that it cannot serve skip it without error', async () => {
    const r = await growth.captureSnapshotsNow(ws.org, ws.owner.id);
    assert.equal(r.capturedCount, 1);
    assert.equal((await SocialAccountSnapshot.findOne({ where: { socialAccountId: account.id } })).followerCount, 77);
    const inbox = require('../../src/services/inbox.service');
    fake(() => { throw new Error('the inbox must not call any platform for TikTok'); });
    assert.equal(await inbox.syncAllAccounts(ws.org), 0);
    assert.equal(calls.length, 0);
  });
  test('a platform with no adapter at all is refused at publish with a plain reason', async () => {
    const orphan = await h.row('social_accounts', { organization_id: ws.org, platform: 'myspace', platform_account_id: 'M1', account_name: 'm', access_token: encrypt('t'), connected_by_user_id: ws.owner.id, status: 'connected' });
    const post = await SocialPost.findByPk(await h.row('social_posts', { organization_id: ws.org, social_account_id: orphan, platform: 'myspace', caption: 'c', status: 'scheduled', approval_status: 'approved', created_by_user_id: ws.owner.id }));
    console.error = () => {};
    await assert.rejects(() => postService.publishNow(ws.org, ws.owner.id, post.id), (e) => e.statusCode === 502 && /Unsupported platform: myspace/.test(e.message));
  });
});

describe('Instagram logins are renewed before they run out', () => {
  const makeDirect = async (ws, expiresInDays, method = 'instagram_login', status = 'connected') => {
    const id = await h.row('social_accounts', { organization_id: ws.org, platform: 'instagram', platform_account_id: `IGR${h.unique()}`, account_name: 'r', access_token: encrypt('OLD-TOKEN'), token_expires_at: new Date(Date.now() + expiresInDays * 86400000), connected_by_user_id: ws.owner.id, status, connection_method: method });
    return id;
  };

  test('one close to expiry is renewed with its own token and the new expiry is saved', async () => {
    const ws = await h.makeWorkspace();
    const id = await makeDirect(ws, 5);
    fake(() => ({ access_token: 'NEW-TOKEN', token_type: 'bearer', expires_in: 5184000 }));
    const r = await accountService.refreshExpiringTokens();
    assert.ok(r.refreshed >= 1);
    const call = calls.find((c) => c.url === 'https://graph.instagram.com/refresh_access_token');
    assert.equal(call.params.grant_type, 'ig_refresh_token'); assert.equal(call.params.access_token, 'OLD-TOKEN');
    const row = await SocialAccount.unscoped().findByPk(id);
    assert.equal(decrypt(row.accessToken), 'NEW-TOKEN');
    assert.ok(row.tokenExpiresAt > new Date(Date.now() + 50 * 86400000));
    assert.equal(row.status, 'connected');
  });
  test('one with plenty of time left is left alone', async () => {
    const ws = await h.makeWorkspace();
    const id = await makeDirect(ws, 40);
    fake(() => { throw new Error('must not be called'); });
    await accountService.refreshExpiringTokens();
    assert.equal(decrypt((await SocialAccount.unscoped().findByPk(id)).accessToken), 'OLD-TOKEN');
  });
  test('one that already expired cannot be renewed: it is marked expired so the screen asks for a reconnect', async () => {
    const ws = await h.makeWorkspace();
    const id = await makeDirect(ws, -2);
    fake(() => { throw new Error('must not be called'); });
    await accountService.refreshExpiringTokens();
    assert.equal((await SocialAccount.findByPk(id)).status, 'expired');
  });
  test('a Facebook-login account is never touched by the renewal job, however close to expiry', async () => {
    const ws = await h.makeWorkspace();
    const id = await makeDirect(ws, 1, 'facebook_login');
    fake(() => { throw new Error('must not be called'); });
    await accountService.refreshExpiringTokens();
    const row = await SocialAccount.unscoped().findByPk(id);
    assert.equal(row.status, 'connected'); assert.equal(decrypt(row.accessToken), 'OLD-TOKEN');
  });
  test('a failed renewal leaves the account as it was, so the next run tries again', async () => {
    const ws = await h.makeWorkspace();
    const id = await makeDirect(ws, 3);
    fake(() => { const e = new Error('Meta is down'); e.response = { data: { error: { message: 'down' } } }; throw e; });
    console.error = () => {};
    const r = await accountService.refreshExpiringTokens();
    assert.ok(r.failed >= 1);
    const row = await SocialAccount.unscoped().findByPk(id);
    assert.equal(row.status, 'connected'); assert.equal(decrypt(row.accessToken), 'OLD-TOKEN');
  });
});

describe('rechecked: failures the person can see and act on', () => {
  test('a login the person removed (code 190) is marked revoked during renewal, not retried until it runs out', async () => {
    const ws = await h.makeWorkspace();
    const id = await h.row('social_accounts', { organization_id: ws.org, platform: 'instagram', platform_account_id: `IGV${h.unique()}`, account_name: 'v', access_token: encrypt('OLD'), token_expires_at: new Date(Date.now() + 3 * 86400000), connected_by_user_id: ws.owner.id, status: 'connected', connection_method: 'instagram_login' });
    fake(() => { const e = new Error('revoked'); e.response = { data: { error: { code: 190, message: 'Error validating access token' } } }; throw e; });
    console.error = () => {};
    const r = await accountService.refreshExpiringTokens();
    assert.ok(r.failed >= 1);
    assert.equal((await SocialAccount.findByPk(id)).status, 'revoked');
  });

  test('"no Instagram is linked to your Page" is not said when Instagram is already connected directly', async () => {
    configure();
    const ws = await h.makeWorkspace();
    fake(igAnswer({ userId: 'IGD1' }));
    await accountService.handleCallback('instagram', 'c', await stateFor(ws, 'instagram'));
    fake(metaAnswer({ pages: [{ id: 'PGD', name: 'Shop', access_token: 'T' }] }));
    const r = await accountService.handleCallback('meta', 'c', await stateFor(ws, 'meta'));
    assert.deepEqual(r.connected.map((c) => c.platform), ['facebook']);
    assert.deepEqual(r.notices, []);
  });

  test('...but is still said when only Facebook is connected, and again after Instagram is removed', async () => {
    configure();
    const ws = await h.makeWorkspace();
    fake(igAnswer({ userId: 'IGD2' }));
    await accountService.handleCallback('instagram', 'c', await stateFor(ws, 'instagram'));
    const ig = await SocialAccount.findOne({ where: { organizationId: ws.org, platform: 'instagram' } });
    await accountService.disconnectAccount(ws.org, ws.owner.id, ig.id);
    fake(metaAnswer({ pages: [{ id: 'PGD2', name: 'Shop', access_token: 'T' }] }));
    const r = await accountService.handleCallback('meta', 'c', await stateFor(ws, 'meta'));
    assert.equal(r.notices.length, 1);
  });

  test('over HTTP, a successful connect redirects with connected=1 and the notice; with nothing to say there is no notice', async () => {
    configure();
    const ws = await h.makeWorkspace();
    const srv = await start();
    try {
      fake(metaAnswer({ pages: [{ id: 'PGH', name: 'Shop', access_token: 'T' }] }));
      const withNotice = await realFetch(`${srv.base}/api/v1/social-accounts/callback/meta?code=c&state=${encodeURIComponent(await stateFor(ws, 'meta'))}`);
      assert.equal(withNotice.status, 302);
      const loc = new URL(withNotice.headers.get('location'));
      assert.equal(loc.pathname, '/settings/accounts');
      assert.equal(loc.searchParams.get('connected'), '1');
      assert.equal(loc.searchParams.get('org'), String(ws.org));
      assert.match(loc.searchParams.get('notice'), /no Instagram account is linked/);

      fake(metaAnswer({ pages: [{ id: 'PGH', name: 'Shop', access_token: 'T' }], igByPage: { PGH: { id: 'IGH', username: 'h' } } }));
      const clean = await realFetch(`${srv.base}/api/v1/social-accounts/callback/meta?code=c&state=${encodeURIComponent(await stateFor(ws, 'meta'))}`);
      const loc2 = new URL(clean.headers.get('location'));
      assert.equal(loc2.searchParams.get('connected'), '1');
      assert.equal(loc2.searchParams.get('notice'), null);
    } finally { await srv.close(); }
  });

  test('over HTTP, a refused code shows the provider\'s own reason, not "Request failed with status code 400"', async () => {
    configure();
    const ws = await h.makeWorkspace();
    const srv = await start();
    console.error = () => {};
    try {
      // Instagram's token endpoint says error_message
      fake(() => { const e = new Error('Request failed with status code 400'); e.response = { status: 400, data: { error_type: 'OAuthException', code: 400, error_message: 'This authorization code has expired' } }; throw e; });
      const ig = await realFetch(`${srv.base}/api/v1/social-accounts/callback/instagram?code=c&state=${encodeURIComponent(await stateFor(ws, 'instagram'))}`);
      assert.equal(new URL(ig.headers.get('location')).searchParams.get('error'), 'This authorization code has expired');
      // Meta says error.message
      fake(() => { const e = new Error('Request failed with status code 400'); e.response = { status: 400, data: { error: { message: 'Error validating verification code. Please make sure your redirect_uri is identical.', code: 100 } } }; throw e; });
      const meta = await realFetch(`${srv.base}/api/v1/social-accounts/callback/meta?code=c&state=${encodeURIComponent(await stateFor(ws, 'meta'))}`);
      assert.match(new URL(meta.headers.get('location')).searchParams.get('error'), /^Error validating verification code/);
      // an error with no provider body falls back to our own message
      fake(() => { throw new Error('socket hang up'); });
      const plain = await realFetch(`${srv.base}/api/v1/social-accounts/callback/meta?code=c&state=${encodeURIComponent(await stateFor(ws, 'meta'))}`);
      assert.equal(new URL(plain.headers.get('location')).searchParams.get('error'), 'socket hang up');
      assert.equal(await SocialAccount.count({ where: { organizationId: ws.org } }), 0);
    } finally { await srv.close(); }
  });
});
