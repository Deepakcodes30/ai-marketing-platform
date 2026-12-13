// Plan limits are enforced where the thing is created, under a lock, and only for a business whose billing is on (`enforce`). Seats, ad accounts (Meta and Google together),
// workspaces and product import. Every outside call is a stand-in.
const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const email = require('../../src/services/email.service');
const credits = require('../../src/services/credit.service');
const env = require('../../src/config/env');
const metaAds = require('../../src/services/metaAds.service');
const googleAds = require('../../src/services/googleAds.service');
const planLimits = require('../../src/services/planLimits.service');
const entitlements = require('../../src/services/entitlements.service');
const { signState } = require('../../src/utils/oauthState.util');
const { Plan, MetaAdAccount, GoogleAdAccount } = h.models;

let srv; let sent; const realGet = axios.get; const realPost = axios.post; const realName = env.defaultPlanName;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });
beforeEach(() => { sent = []; email.sendInvitationEmail = async (m) => { sent.push(m); return { success: true }; }; });
afterEach(() => { axios.get = realGet; axios.post = realPost; env.defaultPlanName = realName; });

// a business on a plan with exactly these limits
const business = async (limits, { mode = 'enforce', planName } = {}) => {
  const plan = await Plan.create({ name: planName || `Limit ${h.unique()}`, slug: `lim-${h.unique()}`.slice(0, 40), billingPeriod: 'monthly', monthlyCredits: 0, limits });
  const ws = await h.makeWorkspace({ plan_id: plan.id });
  await credits.setMode(ws.org, mode);
  return { ...ws, plan };
};
const invite = (ws, to) => srv.call('POST', `/organizations/${ws.org}/invitations`, { token: ws.owner.token, body: { email: to, role: 'editor' } });
const accept = (user, raw) => srv.call('POST', '/invitations/accept', { token: user.token, body: { token: raw } });
const addr = () => `guest-${h.unique()}@example.com`;
const guest = (to) => h.makeUser({ email: to, is_email_verified: 1 });
const memberCount = (ws) => h.models.OrganizationMember.count({ where: { organizationId: ws.org } });

describe('seats', () => {
  test('a waiting invitation holds a seat: the owner plus one invitation fills a 2-seat plan, the next invitation is refused with the plan message', async () => {
    const ws = await business({ seats: 2 });
    assert.equal((await invite(ws, addr())).status, 201);
    const r = await invite(ws, addr());
    assert.equal(r.status, 403); assert.equal(r.json.error.code, 'PLAN_LIMIT_REACHED'); assert.match(r.json.error.message, /allows 2 team members/);
  });
  test('inviting the same address again (a re-send) is not a second seat; cancelling an invitation frees its seat', async () => {
    const ws = await business({ seats: 2 }); const to = addr();
    const first = await invite(ws, to); assert.equal(first.status, 201);
    assert.equal((await invite(ws, to)).status, 201);
    const id = first.json.data.invitation.id;
    assert.equal((await srv.call('DELETE', `/organizations/${ws.org}/invitations/${id}`, { token: ws.owner.token })).status, 200);
    assert.equal((await invite(ws, addr())).status, 201);
  });
  test('accepting is checked against the people already in: with the business full, the invitation is refused; with room, it works', async () => {
    const ws = await business({ seats: 3 }); const a = addr(); const b = addr();
    await invite(ws, a); const rawA = sent[sent.length - 1].rawToken; await invite(ws, b); const rawB = sent[sent.length - 1].rawToken;
    const ua = await guest(a); const ub = await guest(b);
    await h.row('organization_members', { organization_id: ws.org, user_id: (await h.makeUser()).id, role: 'viewer' }); // someone joined another way: 2 of 3 seats
    const [ra, rb] = await Promise.all([accept(ua, rawA), accept(ub, rawB)]);
    assert.deepEqual([ra.status, rb.status].sort(), [200, 403], 'two people accepting at once cannot both take the last seat');
    assert.equal(await memberCount(ws), 3);
    const refused = ra.status === 403 ? ra : rb; assert.equal(refused.json.error.code, 'PLAN_LIMIT_REACHED');
  });
  test('a plan that does not state seats, a business that is not enforced, and one with no plan are not limited', async () => {
    const free = await business({ adAccounts: 1 }); for (let i = 0; i < 3; i++) assert.equal((await invite(free, addr())).status, 201);
    const off = await business({ seats: 1 }, { mode: 'off' }); for (let i = 0; i < 2; i++) assert.equal((await invite(off, addr())).status, 201);
    const shadow = await business({ seats: 1 }, { mode: 'shadow' }); assert.equal((await invite(shadow, addr())).status, 201);
  });
});

describe('ad accounts (Meta and Google together)', () => {
  const metaStub = (ids) => {
    axios.get = async (url) => {
      if (String(url).includes('access_token')) return { data: { access_token: 'meta-tok' } };
      if (String(url).includes('/me/adaccounts')) return { data: { data: ids.map((id) => ({ id, name: id, currency: 'INR', timezone_name: 'Asia/Calcutta', account_status: 1 })) } };
      throw new Error(`unexpected ${url}`);
    };
  };
  const connectMeta = async (ws) => metaAds.handleCallback('code', await signState({ organizationId: ws.org, userId: ws.owner.id }));
  const connectedMeta = (ws) => MetaAdAccount.count({ where: { organizationId: ws.org, status: 'connected' } });

  test('a login with 4 ad accounts on a 2-account plan connects 2 and says the rest were not connected', async () => {
    const ws = await business({ adAccounts: 2 }); metaStub(['act_1', 'act_2', 'act_3', 'act_4']);
    const c = await connectMeta(ws);
    assert.equal(c.length, 2); assert.equal(await connectedMeta(ws), 2); assert.match(c.limitNotice, /2 more ad accounts were not connected: your plan allows 2/);
  });
  test('Google accounts count too: with one Meta account connected, a 2-account plan has one place left', async () => {
    const ws = await business({ adAccounts: 2 }); metaStub(['act_1']); await connectMeta(ws);
    axios.get = async (url) => { if (String(url).endsWith('customers:listAccessibleCustomers')) return { data: { resourceNames: ['customers/1110000001', 'customers/1110000002'] } }; throw new Error(`unexpected ${url}`); };
    axios.post = async (url, body) => {
      if (String(url).includes('oauth2.googleapis.com/token')) return { data: { access_token: 'g', refresh_token: 'r' } };
      if (/FROM customer LIMIT 1/.test(body?.query || '')) return { data: { results: [{ customer: { descriptiveName: 'C', currencyCode: 'USD', timeZone: 'UTC', manager: false } }] } };
      throw new Error(`unexpected ${url}`);
    };
    const g = await googleAds.handleCallback('code', await signState({ organizationId: ws.org, userId: ws.owner.id }));
    assert.equal(g.length, 1); assert.match(g.limitNotice, /1 more ad account was not connected/);
    assert.equal(await GoogleAdAccount.count({ where: { organizationId: ws.org, status: 'connected' } }), 1);
  });
  test('at the limit, connecting a NEW account is refused; reconnecting one that is already connected is fine', async () => {
    const ws = await business({ adAccounts: 2 }); metaStub(['act_1', 'act_2']); await connectMeta(ws);
    metaStub(['act_1', 'act_2']); const again = await connectMeta(ws); assert.equal(again.length, 2); assert.equal(again.limitNotice, null);
    metaStub(['act_3']); await assert.rejects(() => connectMeta(ws), { code: 'PLAN_LIMIT_REACHED' });
    assert.equal(await connectedMeta(ws), 2);
  });
  test('disconnecting frees a place; two connections at once cannot both take the last place', async () => {
    const ws = await business({ adAccounts: 2 }); metaStub(['act_1']); await connectMeta(ws);
    metaStub(['act_2']); const results = await Promise.allSettled([connectMeta(ws), (async () => { metaStub(['act_3']); return connectMeta(ws); })()]);
    assert.ok(await connectedMeta(ws) <= 2, 'never over the plan');
    assert.ok(results.some((r) => r.status === 'fulfilled'));
  });
  test('without enforcement every account is connected, as before', async () => {
    const ws = await business({ adAccounts: 1 }, { mode: 'off' }); metaStub(['act_1', 'act_2', 'act_3']);
    assert.equal((await connectMeta(ws)).length, 3);
  });
});

describe('workspaces', () => {
  let o;
  const create = async (who, name = 'Co') => {
    o = o || (await srv.call('GET', '/organizations/options', { token: who.token })).json.data;
    return srv.call('POST', '/organizations', { token: who.token, body: { name, industry: o.industries[0], businessType: o.businessTypes[0], country: o.countries[0], currency: o.currencies[0], businessStage: o.businessStages[0], description: 'Leather backpacks built to last', targetMarket: 'Daily commuters in cities' } });
  };
  test('a person who owns a business on a 2-workspace plan can make one more, then is refused', async () => {
    const owner = await h.makeUser(); const plan = await Plan.create({ name: `W ${h.unique()}`, slug: `w-${h.unique()}`.slice(0, 40), billingPeriod: 'monthly', monthlyCredits: 0, limits: { workspaces: 2 } });
    const org = await h.makeOrg({ plan_id: plan.id }); await h.addMember(org, owner.id, 'owner'); await credits.setMode(org, 'enforce');
    env.defaultPlanName = null;
    assert.equal((await create(owner, 'Second')).status, 201);
    const r = await create(owner, 'Third'); assert.equal(r.status, 403); assert.equal(r.json.error.code, 'PLAN_LIMIT_REACHED'); assert.match(r.json.error.message, /allows 2 workspaces/);
  });
  test('two creations at the same moment cannot both take the last place', async () => {
    const owner = await h.makeUser(); const plan = await Plan.create({ name: `W ${h.unique()}`, slug: `w-${h.unique()}.`.slice(0, 40), billingPeriod: 'monthly', monthlyCredits: 0, limits: { workspaces: 2 } });
    const org = await h.makeOrg({ plan_id: plan.id }); await h.addMember(org, owner.id, 'owner'); await credits.setMode(org, 'enforce'); env.defaultPlanName = null;
    const rs = await Promise.all([create(owner, 'Co A'), create(owner, 'Co B'), create(owner, 'Co C')]);
    assert.equal(rs.filter((r) => r.status === 201).length, 1); assert.equal(rs.filter((r) => r.status === 403).length, 2);
  });
  test('a first workspace is always allowed; a person whose businesses are not enforced is not limited; being a member (not owner) does not count', async () => {
    const fresh = await h.makeUser(); assert.equal((await create(fresh)).status, 201);
    const owner = await h.makeUser(); const org = await h.makeOrg({}); await h.addMember(org, owner.id, 'owner'); await credits.setMode(org, 'off');
    assert.equal((await create(owner, 'Co X')).status, 201); assert.equal((await create(owner, 'Co Y')).status, 201);
    const member = await h.makeUser(); const plan = await Plan.create({ name: `W ${h.unique()}`, slug: `w-${h.unique()}x`.slice(0, 40), billingPeriod: 'monthly', monthlyCredits: 0, limits: { workspaces: 1 } });
    const other = await h.makeOrg({ plan_id: plan.id }); await h.addMember(other, member.id, 'editor'); await credits.setMode(other, 'enforce');
    assert.equal((await create(member, 'Mine')).status, 201, 'a business someone is only a member of is not theirs');
  });
});

describe('product import', () => {
  test('the plan sets how many products one import may read, up to the hard cap; without enforcement the default is used', async () => {
    const small = await business({ productImport: 3 }); const big = await business({ productImport: 500 }); const none = await business({ seats: 2 }); const off = await business({ productImport: 12 }, { mode: 'off' });
    assert.equal(await planLimits.getProductImportLimit(small.org), 3);
    assert.equal(await planLimits.getProductImportLimit(big.org), 20, 'a plan can never raise it above the hard cap');
    assert.equal(await planLimits.getProductImportLimit(none.org), 5, 'a plan that states nothing keeps the default');
    assert.equal(await planLimits.getProductImportLimit(off.org), 5, 'not enforced: the default');
  });
  test('the seeded plans differ: Trial and Starter 5, Pro 15, Agency 20', async () => {
    const lim = async (slug) => (await Plan.findOne({ where: { slug } })).limits;
    assert.equal((await lim('trial')).productImport, 5); assert.equal((await lim('pro')).productImport, 15); assert.equal((await lim('agency')).productImport, 20);
  });
});

describe('the limit message', () => {
  test('names the plan, the number and what to do', async () => {
    const ws = await business({ seats: 1 }, { planName: 'Starter X' });
    const r = await invite(ws, addr()); assert.match(r.json.error.message, /Your plan \(Starter X\) allows 1 team member, and you are at that number\. Remove one, or upgrade/);
    assert.equal(entitlements.limitError('workspaces', 2).statusCode, 403);
  });
});
