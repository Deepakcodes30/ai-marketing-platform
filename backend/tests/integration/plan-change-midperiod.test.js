const h = require('../helpers/db');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const env = require('../../src/config/env');
const credits = require('../../src/services/credit.service');
const { CreditLot, Plan } = h.models;

let realNow;
const at = (iso) => { credits.clock.now = () => new Date(iso); };
const plan = (slug) => Plan.findOne({ where: { slug } });
const original = {};
before(async () => {
  realNow = credits.clock.now; env.billing.defaultMode = 'enforce';
  for (const p of await Plan.findAll()) original[p.id] = p.monthlyCredits;
});
afterEach(async () => {
  credits.clock.now = realNow;
  for (const [id, monthlyCredits] of Object.entries(original)) await Plan.update({ monthlyCredits }, { where: { id } });
});
after(async () => { env.billing.defaultMode = 'off'; await h.sequelize.close(); });

// A plan's credits can change at any time (a script, or the admin panel). The period already granted must stay as it was, and nothing may start failing.
describe('a plan changes its credits after this period was granted', () => {
  for (const [name, change] of [['more', 50], ['fewer', -50]]) {
    test(`monthly plan, ${name} credits: this month is untouched, next month gets the new number`, async () => {
      const p = await plan('starter');
      const org = await h.makeOrg({ plan_id: p.id });
      at('2026-10-10T10:00:00Z');
      assert.equal((await credits.balance(org)).balance, p.monthlyCredits);
      await p.update({ monthlyCredits: original[p.id] + change });
      assert.equal((await credits.balance(org)).balance, original[p.id]);
      await credits.syncPlanCredits(org);
      assert.equal((await credits.balance(org)).balance, original[p.id]);
      assert.equal(await CreditLot.count({ where: { organizationId: org } }), 1);
      at('2026-11-01T00:00:01Z');
      assert.equal((await credits.balance(org)).balance, original[p.id] + change);
    });
  }

  test('trial: the one grant stays, and spending still works', async () => {
    const p = await plan('trial');
    const org = await h.makeOrg({ plan_id: p.id });
    assert.equal((await credits.balance(org)).balance, original[p.id]);
    await p.update({ monthlyCredits: original[p.id] + 25 });
    assert.equal((await credits.balance(org)).balance, original[p.id]);
    const r = await credits.reserve({ organizationId: org, actionKey: 'test', amount: 1, idempotencyKey: `trial-${org}` });
    assert.ok(r.hold.id);
  });

  test('complimentary plan: same', async () => {
    const p = await plan('pro');
    const org = await h.makeOrg({ plan_id: null });
    at('2026-10-10T10:00:00Z');
    await credits.setComp(org, { planSlug: 'pro', until: '2026-12-31T00:00:00Z' });
    await p.update({ monthlyCredits: original[p.id] + 10 });
    assert.equal((await credits.balance(org)).balance, original[p.id]);
  });
});

describe('leaving a plan and coming back within the month', () => {
  const go = async (org, slug) => { await h.models.Organization.update({ planId: (await plan(slug)).id }, { where: { id: org } }); await credits.syncPlanCredits(org); return (await credits.balance(org)).balance; };
  const clean = async (org) => assert.deepEqual(await require('../../src/services/billingAudit.service').ledger(org), []);

  test('gives back what was taken, not what was used, however often it happens', async () => {
    const [starter, pro] = [await plan('starter'), await plan('pro')];
    const org = await h.makeOrg({ plan_id: starter.id });
    at('2026-10-10T10:00:00Z');
    assert.equal((await credits.balance(org)).balance, starter.monthlyCredits);
    const { hold } = await credits.reserve({ organizationId: org, actionKey: 'test', amount: 100 }); await credits.commit(hold.id);
    for (let i = 0; i < 3; i += 1) {
      assert.equal(await go(org, 'pro'), pro.monthlyCredits);
      assert.equal(await go(org, 'starter'), starter.monthlyCredits - 100);
    }
    await credits.syncPlanCredits(org);
    assert.equal((await credits.balance(org)).balance, starter.monthlyCredits - 100, 'asking again gives nothing more');
    await clean(org);
  });

  test('nothing comes back after the month has ended', async () => {
    const starter = await plan('starter');
    const org = await h.makeOrg({ plan_id: starter.id });
    at('2026-10-30T10:00:00Z');
    await credits.balance(org); await go(org, 'pro');
    at('2026-11-02T10:00:00Z');
    assert.equal(await go(org, 'starter'), starter.monthlyCredits, 'only the new month’s credits');
    await clean(org);
  });
});
