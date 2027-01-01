// Admin Phase 7: a suspended person or business is stopped on every way in and in every background job, nothing is lost, and it carries on when restored.
const h = require('../helpers/db');
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const env = require('../../src/config/env');
const { start } = require('../helpers/http');
const { hashPassword } = require('../../src/utils/password.util');
const { signAssetAccess } = require('../../src/utils/assetSigning.util');
const { signState } = require('../../src/utils/oauthState.util');
const { guardProviderCall } = require('../../src/utils/aiLog.util');
const { runAs } = require('../../src/utils/requestContext.util');
const status = require('../../src/services/accountStatus.service');
const customers = require('../../src/services/admin/customers.service');
const posts = require('../../src/services/socialPost.service');
const batches = require('../../src/services/contentBatch.service');
const { AdminMember, AdminAuditLog, Organization, User, RefreshToken, SocialPost, ContentBatch, OrganizationMember } = h.models;

const PASSWORD = 'correct horse battery staple';
let api; let passwordHash; let boss; let ws; let member;
const ok = (r, s = 200) => { assert.equal(r.status, s, JSON.stringify(r.json)); return r.json.data; };
const answer = (r) => [r.status, r.json?.error?.code];
const admin = async (role) => {
  const u = await h.makeUser({ password_hash: passwordHash, name: 'Admin Person' });
  await AdminMember.create({ userId: u.id, role, status: 'active' });
  u.session = ok(await api.call('POST', '/admin/session', { token: u.token, body: { password: PASSWORD } })).token;
  return u;
};
const req = (who, method, url, body) => api.call(method, `/admin/customers${url}`, { token: who.token, body, headers: { 'X-Admin-Session': who.session } });
const sure = (extra) => ({ reason: 'test', password: PASSWORD, ...extra });
const suspend = (id = ws.org) => req(boss, 'POST', `/businesses/${id}/suspend`, sure());
const restore = (id = ws.org) => req(boss, 'POST', `/businesses/${id}/restore`, sure());

before(async () => { api = await start(); passwordHash = await hashPassword(PASSWORD); });
beforeEach(async () => {
  await h.sequelize.query("UPDATE users SET status = 'active', suspended_at = NULL WHERE status <> 'active'");
  await h.sequelize.query("UPDATE organizations SET status = 'active', suspended_at = NULL WHERE status <> 'active'");
  for (const t of ['admin_audit_log', 'admin_sessions', 'admin_members']) await h.sequelize.query(`DELETE FROM ${t}`);
  boss = await admin('admin');
  ws = await h.makeWorkspace();
  member = await ws.withRole('editor');
});
after(async () => {
  await h.sequelize.query("UPDATE users SET status = 'active', suspended_at = NULL"); await h.sequelize.query("UPDATE organizations SET status = 'active', suspended_at = NULL");
  for (const t of ['admin_audit_log', 'admin_sessions', 'admin_members']) await h.sequelize.query(`DELETE FROM ${t}`);
  await api.close(); await h.sequelize.close();
});

// every route of the app whose address names a business
const businessRoutes = () => {
  const out = [];
  const walk = (stack, prefix) => {
    for (const layer of stack) {
      if (layer.route) for (const method of Object.keys(layer.route.methods)) out.push([method.toUpperCase(), `${prefix}${layer.route.path}`]);
      else if (layer.handle?.stack) {
        const mount = layer.regexp.fast_slash ? '' : `/${layer.regexp.source.replace(/^\^\\\//, '').replace(/\\\/\?\(\?=.*$/, '').replace(/\\\//g, '/')}`;
        walk(layer.handle.stack, prefix + mount);
      }
    }
  };
  walk(require('../../src/routes').stack, '');
  return out.filter(([, p]) => p.includes(':organizationId'));
};

describe('a suspended business', () => {
  test('every address that names it answers "suspended" to its members, and works again after', async () => {
    const routes = businessRoutes().filter(([, p]) => !p.includes('/private-assets/')); // those carry a signature instead of a sign-in: see below
    assert.ok(routes.length > 250, `found ${routes.length} routes`);
    ok(await suspend());
    for (const [method, p] of routes) {
      const url = p.replace(':organizationId', ws.org).replace(/:[A-Za-z]+(\([^)]*\))?\??/g, '1');
      const r = await api.call(method, url, { token: ws.owner.token, ...(method === 'GET' ? {} : { body: {} }) });
      assert.deepEqual(answer(r), [403, 'BUSINESS_SUSPENDED'], `${method} ${p}`);
    }
    assert.deepEqual(answer(await api.call('GET', `/organizations/${ws.org}`, { token: member.token })), [403, 'BUSINESS_SUSPENDED']);
    for (const odd of [`%3${String(ws.org)[0]}${String(ws.org).slice(1)}`, `${ws.org}abc`, `0${ws.org}`]) { // other spellings of the same number
      const r = await api.call('GET', `/organizations/${odd}`, { token: ws.owner.token });
      assert.notEqual(r.status, 200, odd);
    }
    ok(await restore());
    ok(await api.call('GET', `/organizations/${ws.org}`, { token: ws.owner.token }));
  });

  test('a stranger is not told, other businesses are untouched, and the list says which one is suspended', async () => {
    const other = await h.makeOrg(); await h.addMember(other, ws.owner.id, 'owner');
    ok(await suspend());
    const stranger = await h.makeUser();
    assert.deepEqual(answer(await api.call('GET', `/organizations/${ws.org}`, { token: stranger.token })), [404, 'NOT_FOUND']);
    ok(await api.call('GET', `/organizations/${other}`, { token: ws.owner.token }));
    const list = ok(await api.call('GET', '/organizations', { token: ws.owner.token }));
    const rows = list.organizations || list;
    assert.deepEqual(rows.map((o) => [o.id, o.status]).sort(), [[ws.org, 'suspended'], [other, 'active']].sort());
  });

  test('its signed private files and half-finished connections stop too', async () => {
    const { exp, sig } = signAssetAccess(ws.org, 'logo.png');
    const file = () => api.call('GET', `/organizations/${ws.org}/private-assets/logo.png?exp=${exp}&sig=${sig}`);
    assert.equal((await file()).json.error.code, 'NOT_FOUND', 'a valid link to a file that is not there');
    const state = await signState({ organizationId: ws.org, userId: ws.owner.id });
    ok(await suspend());
    assert.deepEqual(answer(await file()), [403, 'BUSINESS_SUSPENDED']);
    for (const service of ['metaAds', 'googleAds']) {
      await assert.rejects(require(`../../src/services/${service}.service`).handleCallback('code', service === 'metaAds' ? state : await signState({ organizationId: ws.org, userId: ws.owner.id })), { code: 'BUSINESS_SUSPENDED' });
    }
  });

  test('no paid AI call is made for it, but a finished job is still booked', async () => {
    let calls = 0;
    const call = (meta) => runAs({ organizationId: ws.org, job: 'x' }, () => guardProviderCall({ kind: 'text', provider: 'p', model: 'm', operation: 'x', ...meta }, async () => { calls += 1; return 1; }));
    await call();
    await Organization.update({ status: 'suspended' }, { where: { id: ws.org } });
    await assert.rejects(call(), { code: 'BUSINESS_SUSPENDED' });
    assert.equal(calls, 1);
    await call({ settling: true });
    assert.equal(calls, 2);
  });

  test('its posts wait; at restore the ones whose time passed become drafts and the rest stay scheduled', async () => {
    const account = await h.row('social_accounts', { organization_id: ws.org, status: 'connected' });
    const post = (minutes) => SocialPost.create({ organizationId: ws.org, socialAccountId: account, platform: 'facebook', status: 'scheduled', approvalStatus: 'approved', scheduledAt: new Date(Date.now() + minutes * 60000), createdByUserId: ws.owner.id }).then((p) => p.id);
    const [late, future] = [await post(-5), await post(600)];
    const due = async () => (await posts.findDuePosts()).map((p) => p.id);
    assert.ok((await due()).includes(late));
    ok(await suspend());
    assert.ok(!(await due()).includes(late));
    await posts.autoPublishDuePost(await SocialPost.findByPk(late)); // picked up a moment before the suspension
    assert.equal((await SocialPost.findByPk(late)).status, 'scheduled', 'it waits: that is not a failure');
    assert.equal(ok(await restore()).postsToReschedule, 1);
    const [a, b] = [await SocialPost.findByPk(late), await SocialPost.findByPk(future)];
    assert.deepEqual([a.status, a.scheduledAt, a.holdReason, b.status], ['draft', null, status.MISSED_WHILE_SUSPENDED, 'scheduled']);
    const held = ok(await api.call('GET', `/organizations/${ws.org}/asset-reviews/held-posts`, { token: ws.owner.token }));
    assert.ok(!JSON.stringify(held).includes(status.MISSED_WHILE_SUSPENDED), 'not listed as a picture problem');
  });

  test('a content batch stops where it is and is picked up after', async () => {
    const batch = await h.row('content_batches', { organization_id: ws.org, status: 'generating', platforms: '["instagram"]', created_by_user_id: ws.owner.id });
    await Organization.update({ status: 'suspended' }, { where: { id: ws.org } });
    assert.deepEqual(await batches.runBatch(batch), { skipped: true });
    await batches.recoverBatches(); await batches.idle();
    const row = await ContentBatch.findByPk(batch);
    assert.deepEqual([row.status, row.runnerToken], ['generating', null]);
    await row.update({ status: 'failed' });
  });

  test('work that runs as the owner stops at the membership check', async () => {
    const { assertMembership } = require('../../src/services/organizationAccess.service');
    await assertMembership(ws.org, ws.owner.id);
    await Organization.update({ status: 'suspended' }, { where: { id: ws.org } });
    await assert.rejects(assertMembership(ws.org, ws.owner.id), { code: 'BUSINESS_SUSPENDED' });
  });
});

describe('background jobs', () => {
  // Every scheduled job, and how it treats a suspended business. A new job fails this test until someone decides.
  const JOBS = {
    'socialPost.autoPublish': 'skips it (findDuePosts, publishToPlatform)', 'inbox.sync': 'skips it', 'socialGrowth.snapshots': 'skips it', 'metaAds.sync': 'skips it, and its automatic ad changes',
    'googleAds.sync': 'skips it, and its automatic ad changes', 'healthScore.check': 'skips it', 'weeklyReport.check': 'skips it', 'learning.refresh': 'skips it', 'storeOrders.metaPurchases': 'sends nothing for it',
    'contentBatch.recover': 'does not start its batches', 'social.tokenRefresh': 'kept: its logins stay alive for a restore', 'credits.sweep': 'kept: settles credits for work already started',
    'billing.sweep': 'kept: settles payments; no renewal emails', 'billing.audit': 'kept: a read-only check', 'admin.sessions': 'not about businesses: deletes old admin sessions',
  };
  test('each one has a decision', () => {
    const dir = path.join(__dirname, '../../src');
    const found = [];
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((f) => (f.isDirectory() ? walk(path.join(d, f.name)) : f.name.endsWith('.js') && found.push(...[...fs.readFileSync(path.join(d, f.name), 'utf8').matchAll(/startScheduler\(\{ name: '([^']+)'/g)].map((m) => m[1]))));
    walk(dir);
    assert.deepEqual(found.sort(), Object.keys(JOBS).sort());
  });

  test('the jobs that work through businesses leave the suspended one out', async () => {
    const other = await h.makeWorkspace();
    const asked = { social_accounts: [], meta: [], google: [] };
    for (const org of [ws.org, other.org]) {
      await h.row('social_accounts', { organization_id: org, status: 'connected', platform: 'x-none' });
      await h.row('meta_ad_accounts', { organization_id: org, status: 'connected' });
      await h.row('google_ad_accounts', { organization_id: org, status: 'connected' });
    }
    await Organization.update({ status: 'suspended' }, { where: { id: ws.org } });
    // what each job reads, seen from the database side
    const m = h.models; const real = {};
    for (const name of ['SocialAccount', 'MetaAdAccount', 'GoogleAdAccount', 'StoreOrder', 'MetaCampaign', 'GoogleCampaign', 'CampaignAnomaly', 'Organization', 'ContentBatch']) {
      real[name] = [m[name].findAll, m[name].unscoped];
      const wrap = (Model, fn) => async (options) => { const rows = await fn.call(Model, options); asked[name] = [...(asked[name] || []), ...rows.map((r) => r.organizationId ?? r.id)]; return name === 'Organization' && options?.attributes?.includes('status') ? rows : []; };
      const plain = m[name].findAll; m[name].findAll = wrap(m[name], plain);
      const unscoped = m[name].unscoped.bind(m[name]); m[name].unscoped = () => { const U = unscoped(); const f = U.findAll; return { findAll: wrap(U, f), findOne: U.findOne.bind(U), findByPk: U.findByPk.bind(U) }; };
    }
    const suspendedIds = status.suspendedBusinessIds;
    try {
      m.Organization.findAll = real.Organization[0]; // the status lookup itself reads businesses
      await require('../../src/services/inbox.service').syncAllAccounts();
      await require('../../src/services/socialGrowth.service').captureSnapshotsForAllAccounts();
      await require('../../src/services/metaAds.service').syncAllAdAccounts();
      await require('../../src/services/googleAds.service').syncAllAdAccounts();
      await require('../../src/services/anomalyDetection.service').detectAndPersistAllCampaigns();
      await require('../../src/services/optimizationExecution.service').processAllForAutomation();
      await require('../../src/services/metaConversions.service').processDue();
      await require('../../src/services/googleConversions.service').processDue();
    } finally {
      for (const [name, [findAll, unscoped]] of Object.entries(real)) { m[name].findAll = findAll; m[name].unscoped = unscoped; }
    }
    assert.equal(typeof suspendedIds, 'function');
    for (const name of ['SocialAccount', 'MetaAdAccount', 'GoogleAdAccount']) {
      assert.ok(asked[name].includes(other.org), `${name}: the active business is worked on`);
      assert.ok(!asked[name].includes(ws.org), `${name}: the suspended one is not`);
    }
    for (const name of ['StoreOrder', 'MetaCampaign', 'GoogleCampaign', 'CampaignAnomaly']) assert.ok(!(asked[name] || []).includes(ws.org), name);
  });

  test('a limited query is not used up by suspended businesses', async () => {
    assert.deepEqual(await status.activeOnly(), {});
    await Organization.update({ status: 'suspended' }, { where: { id: ws.org } });
    const where = await status.activeOnly();
    const members = await OrganizationMember.findAll({ where: { ...where }, attributes: ['organizationId'] });
    assert.ok(members.length && !members.some((x) => x.organizationId === ws.org));
  });
});

describe('a suspended person', () => {
  const EMAIL = (u) => User.findByPk(u.id).then((x) => x.email);
  const signIn = async (u) => api.call('POST', '/auth/login', { body: { email: await EMAIL(u), password: PASSWORD } });
  let who;
  beforeEach(async () => { who = await h.makeUser({ password_hash: passwordHash, name: 'Customer', email: `c${h.unique()}@example.com` }); await h.addMember(ws.org, who.id, 'editor'); });

  test('is signed out at once, cannot sign in, refresh or finish a connection, and can after a restore', async () => {
    const session = await signIn(who); assert.equal(session.status, 200);
    const cookie = session.cookies.map((c) => c.split(';')[0]).join('; ');
    const state = await signState({ organizationId: ws.org, userId: who.id });
    ok(await req(boss, 'POST', `/users/${who.id}/suspend`, sure()));
    assert.deepEqual(answer(await api.call('GET', '/users/me', { token: who.token })), [403, 'ACCOUNT_SUSPENDED']);
    assert.deepEqual(answer(await api.call('GET', `/organizations/${ws.org}`, { token: who.token })), [403, 'ACCOUNT_SUSPENDED']);
    assert.deepEqual(answer(await signIn(who)), [403, 'ACCOUNT_SUSPENDED']);
    assert.equal((await api.call('POST', '/auth/login', { body: { email: await EMAIL(who), password: 'wrong' } })).json.error.code, 'INVALID_CREDENTIALS', 'a stranger guessing learns nothing');
    assert.notEqual((await api.call('POST', '/auth/refresh-token', { headers: { cookie } })).status, 200);
    assert.equal(await RefreshToken.count({ where: { userId: who.id, revokedAt: null } }), 0);
    await assert.rejects(require('../../src/services/metaAds.service').handleCallback('code', state), { code: 'ACCOUNT_SUSPENDED' });
    ok(await api.call('GET', `/organizations/${ws.org}`, { token: ws.owner.token })); // the others in the business carry on
    ok(await req(boss, 'POST', `/users/${who.id}/restore`, sure()));
    assert.equal((await signIn(who)).status, 200);
  });

  test('a session that was still open is refused and closed at its next refresh', async () => {
    const session = await signIn(who);
    await User.update({ status: 'suspended' }, { where: { id: who.id } });
    const r = await api.call('POST', '/auth/refresh-token', { headers: { cookie: session.cookies.map((c) => c.split(';')[0]).join('; ') } });
    assert.deepEqual(answer(r), [403, 'ACCOUNT_SUSPENDED']);
    assert.equal(await RefreshToken.count({ where: { userId: who.id, revokedAt: null } }), 0);
  });

  test('the businesses they own can be suspended with them, and restored with them', async () => {
    const r = ok(await req(boss, 'POST', `/users/${ws.owner.id}/suspend`, sure({ withBusinesses: true })));
    assert.equal(r.businesses, 1);
    assert.deepEqual(answer(await api.call('GET', `/organizations/${ws.org}`, { token: member.token })), [403, 'BUSINESS_SUSPENDED']);
    const log = await AdminAuditLog.findAll({ where: { action: ['customers.user_suspended', 'customers.business_suspended'] } });
    assert.deepEqual(log.map((e) => [e.action, e.organizationId, e.targetUserId]).sort(), [['customers.business_suspended', ws.org, null], ['customers.user_suspended', null, ws.owner.id]].sort());
    assert.equal(ok(await req(boss, 'POST', `/users/${ws.owner.id}/restore`, sure({ withBusinesses: true }))).businesses, 1);
    ok(await api.call('GET', `/organizations/${ws.org}`, { token: member.token }));
  });

  test('an administrator cannot be suspended here, not even by themselves', async () => {
    const other = await admin('analyst');
    for (const id of [other.id, boss.id]) assert.deepEqual(answer(await req(boss, 'POST', `/users/${id}/suspend`, sure())), [409, 'IS_ADMINISTRATOR']);
  });
});

test('suspending needs the right role, the password and a reason, and cannot be done twice', async () => {
  const support = await admin('support_admin');
  assert.equal((await req(support, 'POST', `/businesses/${ws.org}/suspend`, sure())).status, 403);
  assert.deepEqual(answer(await req(boss, 'POST', `/businesses/${ws.org}/suspend`, sure({ password: 'wrong' }))), [403, 'PASSWORD_INCORRECT']);
  assert.equal((await req(boss, 'POST', `/businesses/${ws.org}/suspend`, { password: PASSWORD })).status, 422);
  assert.equal(await status.isBusinessSuspended(ws.org), false);
  ok(await suspend());
  assert.deepEqual(answer(await suspend()), [409, 'NOT_CHANGED']);
  assert.equal(await AdminAuditLog.count({ where: { action: 'customers.business_suspended', organizationId: ws.org } }), 1);
  assert.equal((await customers.business({ access: await require('../../src/services/admin/roles.service').accessOf('admin') }, ws.org)).history.length, 1);
});
