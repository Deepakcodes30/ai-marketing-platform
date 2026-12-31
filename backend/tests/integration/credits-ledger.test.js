const h = require('../helpers/db');
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const env = require('../../src/config/env');
const credits = require('../../src/services/credit.service');
const { CreditLot, CreditHold, CreditTransaction, BillingAccount, Plan } = h.models;

const plan = (slug) => Plan.findOne({ where: { slug } });
let realNow;
const at = (iso) => { credits.clock.now = () => new Date(iso); };
before(() => { realNow = credits.clock.now; env.billing.defaultMode = 'enforce'; });
after(async () => { credits.clock.now = realNow; env.billing.defaultMode = 'off'; await h.sequelize.close(); });
afterEach(() => { credits.clock.now = realNow; env.billing.staleHoldMinutes = 30; });

// A business on a given plan (null = no plan).
const orgOn = async (slug) => {
  const p = slug ? await plan(slug) : null;
  return h.makeOrg({ plan_id: p ? p.id : null });
};
const grantTo = (org, amount, extra = {}) => credits.grant({ organizationId: org, source: 'topup', amount, idempotencyKey: `t:${org}:${h.unique()}`, ...extra });
const bal = async (org) => (await credits.balance(org)).balance;

// The ledger must always explain itself: every credit ever granted, spent, refunded or expired adds up to what the lots hold.
const assertLedgerBalances = async (org) => {
  const txs = await CreditTransaction.findAll({ where: { organizationId: org }, raw: true });
  const lots = await CreditLot.findAll({ where: { organizationId: org }, raw: true });
  assert.equal(txs.reduce((n, t) => n + t.amount, 0), lots.reduce((n, l) => n + l.remaining, 0), 'sum of transactions == sum of lot balances');
  for (const l of lots) assert.ok(l.remaining >= 0 && l.remaining <= l.granted, `lot ${l.id} stays within 0..granted`);
};

describe('modes', () => {
  test('a business with no billing settings follows the platform default; "off" does nothing at all', async () => {
    const org = await orgOn('pro');
    env.billing.defaultMode = 'off';
    try {
      assert.equal(await credits.getMode(org), 'off');
      assert.deepEqual(await credits.balance(org), { mode: 'off', enabled: false });
      assert.equal(await CreditLot.count({ where: { organizationId: org } }), 0, 'off never grants');
    } finally { env.billing.defaultMode = 'enforce'; }
    assert.equal(await credits.getMode(org), 'enforce');
  });
  test('a per-business mode overrides the default, and only valid modes are accepted', async () => {
    const org = await orgOn('pro');
    await credits.setMode(org, 'shadow');
    assert.equal(await credits.getMode(org), 'shadow');
    await assert.rejects(() => credits.setMode(org, 'free-for-all'), { code: 'VALIDATION_ERROR' });
  });
});

describe('monthly plan credits', () => {
  test('the first look grants the plan credits once; asking again (even in parallel) never grants twice', async () => {
    const org = await orgOn('starter');
    at('2026-10-10T10:00:00Z');
    const results = await Promise.all(Array.from({ length: 8 }, () => credits.balance(org)));
    assert.ok(results.every((r) => r.balance === 300));
    assert.equal(await CreditLot.count({ where: { organizationId: org } }), 1);
    assert.equal(await CreditTransaction.count({ where: { organizationId: org, type: 'grant' } }), 1);
    await assertLedgerBalances(org);
  });
  test('credits do NOT roll over: next month starts at the plan amount and the unused remainder is recorded as expired', async () => {
    const org = await orgOn('starter');
    at('2026-10-10T10:00:00Z');
    const { hold } = await credits.reserve({ organizationId: org, actionKey: 'hook_generate', amount: 100 });
    await credits.commit(hold.id);
    assert.equal(await bal(org), 200);
    at('2026-11-02T09:00:00Z');
    const b = await credits.balance(org);
    assert.equal(b.balance, 300, 'a fresh 300, not 500');
    const expired = await CreditTransaction.findAll({ where: { organizationId: org, type: 'expire' }, raw: true });
    assert.deepEqual(expired.map((t) => t.amount), [-200]);
    await assertLedgerBalances(org);
  });
  test('the reset date is the first of next month (UTC) and is shown to the user', async () => {
    const org = await orgOn('pro');
    at('2026-12-31T23:59:00Z');
    assert.equal((await credits.balance(org)).nextReset.toISOString(), '2027-01-01T00:00:00.000Z');
  });
  test('a business with no plan has nothing to spend (and nothing is invented for it)', async () => {
    const org = await orgOn(null);
    const b = await credits.balance(org);
    assert.equal(b.balance, 0);
    await assert.rejects(() => credits.reserve({ organizationId: org, actionKey: 'hook_generate', amount: 1 }), { code: 'INSUFFICIENT_CREDITS', statusCode: 402 });
  });
});

describe('the trial', () => {
  test('gets its credits once, for the trial length only', async () => {
    const org = await orgOn('trial');
    const b = await credits.balance(org);
    assert.equal(b.balance, 100);
    assert.equal(b.nextReset, null);
    const [lot] = await CreditLot.findAll({ where: { organizationId: org } });
    const orgRow = await h.models.Organization.findByPk(org);
    assert.equal(lot.expiresAt.getTime(), orgRow.createdAt.getTime() + 14 * 86400000);
  });
  test('after the trial ends the credits are gone and none are granted again', async () => {
    const org = await orgOn('trial');
    await credits.balance(org);
    credits.clock.now = () => new Date(Date.now() + 15 * 86400000);
    assert.equal(await bal(org), 0);
    credits.clock.now = () => new Date(Date.now() + 60 * 86400000);
    assert.equal(await bal(org), 0, 'a later month does not restart the trial');
    await assertLedgerBalances(org);
  });
});

describe('spending: reserve, commit, release', () => {
  test('reserve takes the credits at once; commit keeps them; both are safe to repeat', async () => {
    const org = await orgOn('pro');
    const { hold } = await credits.reserve({ organizationId: org, actionKey: 'video_generate', amount: 50 });
    assert.equal(await bal(org), 950);
    assert.equal((await credits.balance(org)).pending, 50);
    assert.equal(await credits.commit(hold.id), true);
    assert.equal(await credits.commit(hold.id), true);
    assert.equal(await bal(org), 950, 'committing twice charges once');
    assert.equal((await credits.balance(org)).pending, 0);
    assert.equal(await credits.release(hold.id), false, 'a committed hold cannot be released as a failure');
    assert.equal(await bal(org), 950);
    await assertLedgerBalances(org);
  });
  test('release gives everything back exactly once, even if called many times at once', async () => {
    const org = await orgOn('pro');
    const { hold } = await credits.reserve({ organizationId: org, actionKey: 'video_generate', amount: 50 });
    const out = await Promise.all(Array.from({ length: 6 }, () => credits.release(hold.id, 'action failed')));
    assert.equal(out.filter(Boolean).length, 1, 'exactly one caller does the refund');
    assert.equal(await bal(org), 1000);
    assert.equal((await CreditHold.findByPk(hold.id)).status, 'released');
    await assertLedgerBalances(org);
  });
  test('not enough credits: 402 INSUFFICIENT_CREDITS with the numbers, and nothing is taken or recorded', async () => {
    const org = await orgOn('trial');
    await credits.balance(org);
    const holdsBefore = await CreditHold.count({ where: { organizationId: org } });
    await assert.rejects(() => credits.reserve({ organizationId: org, actionKey: 'video_generate', amount: 101 }), (e) => e.statusCode === 402 && e.code === 'INSUFFICIENT_CREDITS' && e.details.required === 101 && e.details.available === 100);
    assert.equal(await bal(org), 100);
    assert.equal(await CreditHold.count({ where: { organizationId: org } }), holdsBefore, 'a refused reserve leaves no hold behind');
  });
  test('amounts must be positive whole numbers', async () => {
    const org = await orgOn('pro');
    for (const bad of [0, -5, 1.5, NaN, '3', null]) await assert.rejects(() => credits.reserve({ organizationId: org, actionKey: 'x', amount: bad }), { code: 'VALIDATION_ERROR' });
  });
  test('soonest-expiring credits are spent first, so the monthly credits go before a top-up that lasts longer', async () => {
    const org = await orgOn('starter');
    await credits.balance(org); // 300 plan credits expiring at month end
    await grantTo(org, 50, { expiresAt: new Date(Date.now() + 400 * 86400000) });
    await grantTo(org, 20); // never expires
    const { hold } = await credits.reserve({ organizationId: org, actionKey: 'x', amount: 310 });
    assert.deepEqual(hold.allocations.map((a) => a.amount), [300, 10], 'plan lot emptied first, then the 50 lot');
    const b = await credits.balance(org);
    assert.deepEqual(b.lots.map((l) => [l.source, l.remaining]).sort(), [['topup', 20], ['topup', 40]]);
    await assertLedgerBalances(org);
  });
  test('a release puts credits back into the lots they came from', async () => {
    const org = await orgOn('starter');
    await credits.balance(org);
    await grantTo(org, 50, { expiresAt: new Date(Date.now() + 400 * 86400000) });
    const { hold } = await credits.reserve({ organizationId: org, actionKey: 'x', amount: 320 });
    await credits.release(hold.id);
    const b = await credits.balance(org);
    assert.deepEqual(b.lots.map((l) => [l.source, l.remaining]).sort(), [['plan', 300], ['topup', 50]]);
    await assertLedgerBalances(org);
  });
  test('if the credits expired while the action ran, the refund still arrives as a short-lived lot (never lost)', async () => {
    const org = await orgOn('starter');
    at('2026-10-31T23:00:00Z');
    const { hold } = await credits.reserve({ organizationId: org, actionKey: 'x', amount: 40 });
    at('2026-11-01T01:00:00Z');
    assert.equal(await credits.release(hold.id, 'action failed'), true);
    const b = await credits.balance(org);
    assert.equal(b.balance, 300 + 40, 'November plan credits plus the 40 returned');
    const refundLot = b.lots.find((l) => l.source === 'adjustment');
    assert.equal(refundLot.remaining, 40);
    assert.equal(refundLot.expiresAt.toISOString(), '2026-11-08T01:00:00.000Z');
    await assertLedgerBalances(org);
  });
  test('a committed hold can be refunded by support, once', async () => {
    const org = await orgOn('pro');
    const { hold } = await credits.reserve({ organizationId: org, actionKey: 'x', amount: 10 });
    await credits.commit(hold.id);
    assert.equal(await credits.refund(hold.id, 'bad output'), true);
    assert.equal(await credits.refund(hold.id, 'bad output'), false);
    assert.equal(await bal(org), 1000);
    assert.equal((await CreditHold.findByPk(hold.id)).status, 'refunded');
    await assertLedgerBalances(org);
  });
});

describe('concurrency: credits can never be spent twice', () => {
  test('40 simultaneous 1-credit spends against 25 credits: exactly 25 succeed, 15 get 402, the balance is exactly 0', async () => {
    const org = await orgOn(null);
    await grantTo(org, 25);
    const results = await Promise.allSettled(Array.from({ length: 40 }, () => credits.reserve({ organizationId: org, actionKey: 'x', amount: 1 })));
    const ok = results.filter((r) => r.status === 'fulfilled');
    const refused = results.filter((r) => r.status === 'rejected');
    assert.equal(ok.length, 25);
    assert.equal(refused.length, 15);
    assert.ok(refused.every((r) => r.reason.code === 'INSUFFICIENT_CREDITS'), 'refusals are clean 402s, not deadlocks or crashes');
    assert.equal(await bal(org), 0);
    assert.equal(await CreditHold.count({ where: { organizationId: org } }), 25);
    await assertLedgerBalances(org);
  });
  test('mixed reserve / commit / release storms keep the ledger exact', async () => {
    const org = await orgOn(null);
    await grantTo(org, 60);
    const holds = (await Promise.all(Array.from({ length: 30 }, () => credits.reserve({ organizationId: org, actionKey: 'x', amount: 2 })))).map((r) => r.hold);
    assert.equal(await bal(org), 0);
    await Promise.all(holds.map((hd, i) => (i % 2 ? credits.commit(hd.id) : credits.release(hd.id))));
    assert.equal(await bal(org), 30, '15 released x 2 credits come back');
    await assertLedgerBalances(org);
  });
  test('the same request retried with one idempotency key is charged once and gets the same hold', async () => {
    const org = await orgOn('pro');
    const key = `req:${org}:x:abc`;
    const all = await Promise.all(Array.from({ length: 8 }, () => credits.reserve({ organizationId: org, actionKey: 'x', amount: 7, idempotencyKey: key })));
    assert.equal(new Set(all.map((r) => String(r.hold.id))).size, 1);
    assert.equal(all.filter((r) => !r.reused).length, 1);
    assert.equal(await bal(org), 993);
    await credits.release(all[0].hold.id);
    const again = await credits.reserve({ organizationId: org, actionKey: 'x', amount: 7, idempotencyKey: key });
    assert.equal(again.reused, false, 'after a failure the key is free, so the user can retry and pay normally');
    assert.equal(await bal(org), 993);
    await assertLedgerBalances(org);
  });
  test('two businesses never block or affect each other', async () => {
    const [a, b] = [await orgOn('starter'), await orgOn('starter')];
    await Promise.all([credits.balance(a), credits.balance(b)]);
    await Promise.all(Array.from({ length: 10 }, () => credits.reserve({ organizationId: a, actionKey: 'x', amount: 10 })));
    assert.equal(await bal(a), 200);
    assert.equal(await bal(b), 300);
    await assertLedgerBalances(a); await assertLedgerBalances(b);
  });
});

describe('grants, debits, free accounts', () => {
  test('a grant with the same key is applied once (a re-run script or double click is harmless)', async () => {
    const org = await orgOn(null);
    const key = `topup:order-77:${h.unique()}`;
    const rs = await Promise.all(Array.from({ length: 5 }, () => credits.grant({ organizationId: org, source: 'topup', amount: 100, idempotencyKey: key })));
    assert.equal(rs.filter((r) => r.created).length, 1);
    assert.equal(await bal(org), 100);
  });
  test('a grant key cannot be reused to reach another business', async () => {
    const [a, b] = [await orgOn(null), await orgOn(null)];
    const key = `k:${h.unique()}`;
    await credits.grant({ organizationId: a, source: 'topup', amount: 5, idempotencyKey: key });
    await assert.rejects(() => credits.grant({ organizationId: b, source: 'topup', amount: 5, idempotencyKey: key }), { code: 'IDEMPOTENCY_CONFLICT' });
    assert.equal(await bal(b), 0);
  });
  test('grants validate their input, and plan credits can only come from a plan', async () => {
    const org = await orgOn(null);
    await assert.rejects(() => credits.grant({ organizationId: org, source: 'plan', amount: 5, idempotencyKey: 'k1' }), { code: 'VALIDATION_ERROR' });
    await assert.rejects(() => credits.grant({ organizationId: org, source: 'topup', amount: -5, idempotencyKey: 'k2' }), { code: 'VALIDATION_ERROR' });
    await assert.rejects(() => credits.grant({ organizationId: org, source: 'topup', amount: 5 }), { code: 'VALIDATION_ERROR' });
    await assert.rejects(() => credits.grant({ organizationId: 999999999, source: 'topup', amount: 5, idempotencyKey: 'k3' }), { code: 'NOT_FOUND' });
  });
  test('a top-up that expires is dropped at expiry; one that never expires stays', async () => {
    const org = await orgOn(null);
    await grantTo(org, 30, { expiresAt: new Date(Date.now() + 5 * 86400000) });
    await grantTo(org, 70);
    credits.clock.now = () => new Date(Date.now() + 10 * 86400000);
    assert.equal(await bal(org), 70);
    await assertLedgerBalances(org);
  });
  test('debit takes credits back by hand, once, and refuses to go below zero', async () => {
    const org = await orgOn(null);
    await grantTo(org, 40);
    assert.deepEqual(await credits.debit({ organizationId: org, amount: 15, idempotencyKey: 'fix-1' }), { debited: true });
    assert.deepEqual(await credits.debit({ organizationId: org, amount: 15, idempotencyKey: 'fix-1' }), { debited: false });
    assert.equal(await bal(org), 25);
    await assert.rejects(() => credits.debit({ organizationId: org, amount: 26, idempotencyKey: 'fix-2' }), { code: 'INSUFFICIENT_CREDITS' });
    await assertLedgerBalances(org);
  });
  test('comp: an admin can give a business a free plan with no payment, and it works immediately', async () => {
    const org = await orgOn('trial');
    const until = new Date(Date.now() + 30 * 86400000);
    await credits.setComp(org, { planSlug: 'agency', until, note: 'pilot customer' });
    const b = await credits.balance(org);
    assert.equal(b.plan.slug, 'agency');
    assert.equal(b.comp.note, 'pilot customer');
    assert.ok(b.balance >= 4000, 'the comp plan credits are available at once');
    assert.ok(b.lots.some((l) => l.source === 'comp'));
    await assertLedgerBalances(org);
  });
  test('comp: it ends on its date (the real plan applies again) and can be revoked; granting twice does not double the credits', async () => {
    const org = await orgOn('starter');
    const until = new Date(Date.now() + 5 * 86400000);
    await credits.setComp(org, { planSlug: 'pro', until });
    await credits.setComp(org, { planSlug: 'pro', until });
    assert.equal(await CreditLot.count({ where: { organizationId: org, source: 'comp' } }), 1);
    credits.clock.now = () => new Date(Date.now() + 6 * 86400000);
    const after = await credits.balance(org);
    assert.equal(after.plan.slug, 'starter');
    assert.equal(after.comp, null);
    await credits.revokeComp(org);
    await assert.rejects(() => credits.setComp(org, { planSlug: 'nope' }), { code: 'NOT_FOUND' });
    await assert.rejects(() => credits.setComp(org, { planSlug: 'pro', until: new Date(Date.now() - 1000) }), { code: 'VALIDATION_ERROR' });
  });
  test('comp for one business does not touch another', async () => {
    const [a, b] = [await orgOn('starter'), await orgOn('starter')];
    await credits.setComp(a, { planSlug: 'agency' });
    assert.equal((await credits.balance(b)).plan.slug, 'starter');
    assert.equal((await BillingAccount.findByPk(b)).compPlanId, null);
  });
});

describe('housekeeping', () => {
  test('a long-running request that keeps its heartbeat is NOT released by the sweeper, one that went silent is', async () => {
    const org = await orgOn('pro');
    const { hold: alive } = await credits.reserve({ organizationId: org, actionKey: 'x', amount: 7 });
    const { hold: dead } = await credits.reserve({ organizationId: org, actionKey: 'x', amount: 7 });
    await CreditHold.update({ createdAt: new Date(Date.now() - 3 * 3600000) }, { where: { id: [alive.id, dead.id] }, silent: true });
    assert.equal(await credits.touch(alive.id), true);
    // the sweeper works on the whole database, so holds other tests left open may be swept too: only these two are judged
    assert.ok((await credits.sweepStaleHolds()) >= 1);
    assert.equal((await CreditHold.findByPk(alive.id)).status, 'held');
    assert.equal((await CreditHold.findByPk(dead.id)).status, 'released');
    assert.equal(await credits.touch(dead.id), false); // a released hold cannot be revived
    await credits.commit(alive.id);
  });
  test('a hold abandoned by a crashed request is released by the sweeper; fresh and settled holds are left alone', async () => {
    const org = await orgOn('pro');
    const { hold: stale } = await credits.reserve({ organizationId: org, actionKey: 'x', amount: 30 });
    const { hold: fresh } = await credits.reserve({ organizationId: org, actionKey: 'x', amount: 5 });
    const { hold: done } = await credits.reserve({ organizationId: org, actionKey: 'x', amount: 5 });
    await credits.commit(done.id);
    await CreditHold.update({ createdAt: new Date(Date.now() - 2 * 3600000) }, { where: { id: [stale.id, done.id] }, silent: true });
    assert.equal(await credits.sweepStaleHolds(), 1);
    assert.equal((await CreditHold.findByPk(stale.id)).status, 'released');
    assert.equal((await CreditHold.findByPk(fresh.id)).status, 'held');
    assert.equal((await CreditHold.findByPk(done.id)).status, 'committed');
    assert.equal(await credits.sweepStaleHolds(), 0);
    assert.equal(await bal(org), 1000 - 5 - 5);
    await assertLedgerBalances(org);
  });
  test('the expiry sweeper zeroes lapsed lots once', async () => {
    const org = await orgOn(null);
    await grantTo(org, 10, { expiresAt: new Date(Date.now() + 3600000) });
    credits.clock.now = () => new Date(Date.now() + 2 * 3600000);
    assert.ok((await credits.sweepExpired()) >= 1);
    const second = await credits.sweepExpired();
    assert.equal(await CreditTransaction.count({ where: { organizationId: org, type: 'expire' } }), 1);
    assert.ok(second >= 0);
    await assertLedgerBalances(org);
  });
});

describe('reading', () => {
  test('history lists newest first, pages by id, and only for that business', async () => {
    const [a, b] = [await orgOn(null), await orgOn(null)];
    for (let i = 0; i < 5; i++) await grantTo(a, 1 + i);
    await grantTo(b, 99);
    const page1 = await credits.history(a, { limit: 3 });
    assert.deepEqual(page1.map((t) => t.amount), [5, 4, 3]);
    const page2 = await credits.history(a, { limit: 3, beforeId: page1[2].id });
    assert.deepEqual(page2.map((t) => t.amount), [2, 1]);
    assert.ok(![...page1, ...page2].some((t) => t.amount === 99));
  });
  test('prices lists only active actions; setPrice changes one and marks it checked', async () => {
    const list = await credits.prices();
    assert.ok(list.length >= 35 && list.every((p) => p.credits > 0 && p.provisional === true));
    try {
      await credits.setPrice('hook_generate', 3);
      assert.equal((await credits.prices()).find((p) => p.action === 'hook_generate').credits, 3);
      assert.equal((await credits.prices()).find((p) => p.action === 'hook_generate').provisional, false);
    } finally {
      await h.models.CreditAction.update({ credits: 1, provisional: true }, { where: { actionKey: 'hook_generate' } }); // the price list is shared by every test
    }
    await assert.rejects(() => credits.setPrice('nope', 1), { code: 'NOT_FOUND' });
    await assert.rejects(() => credits.setPrice('hook_generate', 0), { code: 'VALIDATION_ERROR' });
  });
});
