// Admin Phase 6: provider prices and the exchange rate, the cost saved on each AI call, margin, and the check against provider invoices.
const h = require('../helpers/db');
const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const env = require('../../src/config/env');
const { start } = require('../helpers/http');
const { hashPassword } = require('../../src/utils/password.util');
const meter = require('../../src/services/metering/aiMeter.service');
const { buildReport } = require('../../src/services/metering/aiCostReport');
const providers = require('../../src/services/admin/providers.service');
const { runAs } = require('../../src/utils/requestContext.util');
const { AiUsageEvent, AdminMember, AdminAuditLog, ProviderRateVersion, CreditAction, Plan, BillingPayment, BillingInvoice, BillingCreditNote, CreditTransaction } = h.models;

const PASSWORD = 'correct horse battery staple';
const TABLES = ['ai_usage_events', 'provider_rate_versions', 'fx_rate_versions', 'provider_invoices', 'price_version_events', 'admin_audit_log', 'admin_sessions', 'admin_members'];
const MODEL = { provider: 'anthropic', model: 'claude-sonnet-5' };
const wipe = async () => {
  for (const t of TABLES) await h.sequelize.query(`DELETE FROM ${t}`);
  await BillingCreditNote.destroy({ where: {} });
  await BillingInvoice.destroy({ where: {} });
  await h.sequelize.query("DELETE FROM billing_payments WHERE provider = 'costtest'");
};
let api; let passwordHash; let boss; let org;

const ok = (r, status = 200) => { assert.equal(r.status, status, JSON.stringify(r.json)); return r.json.data; };
const codeOf = (r) => r.json?.error?.code;
const req = (who, method, url, body) => api.call(method, `/admin${url}`, { token: who.token, body, headers: { 'X-Admin-Session': who.session } });
const admin = async (role) => {
  const u = await h.makeUser({ password_hash: passwordHash, name: 'Admin Person' });
  await AdminMember.create({ userId: u.id, role, status: 'active' });
  u.session = ok(await api.call('POST', '/admin/session', { token: u.token, body: { password: PASSWORD } })).token;
  return u;
};
const sure = (extra) => ({ reason: 'test', password: PASSWORD, ...extra });
const publishRate = (prices, extra = {}, who = boss) => req(who, 'POST', '/providers/rates', sure({ ...MODEL, currency: 'USD', prices, effectiveFrom: '2020-01-01', source: 'https://example.com/pricing', ...extra }));
const publishFx = (rate, extra = {}) => req(boss, 'POST', '/providers/fx', sure({ rate, effectiveFrom: '2020-01-01', source: 'bank statement', ...extra }));
const call = async (usage = { inputTokens: 1_000_000, outputTokens: 100_000 }, extra = {}) => {
  await runAs({ organizationId: org.id, job: 'test' }, () => meter.record({ kind: 'text', ...MODEL, operation: 'test', status: 'ok', durationMs: 5, usage, ...extra }));
  await meter.flush();
  return AiUsageEvent.findOne({ order: [['id', 'DESC']] });
};
const event = (extra = {}) => AiUsageEvent.create({ organizationId: org.id, source: 'request', route: 'POST /x', requestId: 'r1', kind: 'text', operation: 'test', ...MODEL, status: 'ok', inputTokens: 1_000_000, outputTokens: 0, createdAt: new Date(), ...extra });
const month = () => new Date().toISOString().slice(0, 7);

before(async () => { env.metering.enabled = true; api = await start(); passwordHash = await hashPassword(PASSWORD); });
beforeEach(async () => {
  await wipe();
  org = { id: await h.makeOrg() };
  boss = await admin('admin');
});
after(async () => { await meter.flush(); await wipe(); env.metering.enabled = false; await api.close(); await h.sequelize.close(); });

describe('a cost on every call', () => {
  test('is worked out from the published price and rate, saved with their versions, and a later price leaves it alone', async () => {
    const rate = ok(await publishRate({ inputPerMTok: 3, outputPerMTok: 15 }));
    const fx = ok(await publishFx(90));
    const first = await call();
    assert.equal(Number(first.costMicros), 4_500_000); // $3 + $1.50
    assert.equal(first.costCurrency, 'USD');
    assert.equal(Number(first.costInrMicros), 405_000_000); // ₹405
    assert.deepEqual([first.costState, first.rateVersionId, first.fxVersionId], ['priced', rate.versionId, fx.versionId]);
    ok(await publishRate({ inputPerMTok: 6, outputPerMTok: 30 }, { effectiveFrom: new Date().toISOString().slice(0, 10) }));
    const second = await call();
    assert.equal(Number(second.costMicros), 9_000_000);
    await first.reload();
    assert.deepEqual([Number(first.costMicros), first.rateVersionId], [4_500_000, rate.versionId]);
  });

  test('is left empty with the reason when it cannot be known, and is never zero', async () => {
    let row = await call();
    assert.deepEqual([row.costMicros, row.costInrMicros, row.costState], [null, null, 'no_price']);
    ok(await publishRate({ inputPerMTok: 3, outputPerMTok: 15 }));
    row = await call();
    assert.deepEqual([Number(row.costMicros), row.costInrMicros, row.costState], [4_500_000, null, 'no_fx']);
    ok(await publishFx(90));
    row = await call({});
    assert.deepEqual([row.costMicros, row.costState], [null, 'unreported']);
    row = await call({}, { status: 'error' });
    assert.deepEqual([row.costMicros, row.costState], [null, 'charge_unknown']);
  });

  test('uses the model the provider says it served, when that one has a price', async () => {
    ok(await publishRate({ inputPerMTok: 3 }));
    ok(await publishRate({ inputPerMTok: 5 }, { model: 'claude-sonnet-5-0930' }));
    ok(await publishFx(100));
    const row = await call({ inputTokens: 1_000_000, servedModel: 'claude-sonnet-5-0930' });
    assert.deepEqual([row.servedModel, Number(row.costInrMicros)], ['claude-sonnet-5-0930', 500_000_000]);
    const other = await call({ inputTokens: 1_000_000, servedModel: 'claude-sonnet-5-1001' });
    assert.equal(Number(other.costInrMicros), 300_000_000, 'no price for that one: the price of the model asked for');
  });

  test('an Indian-rupee price needs no exchange rate', async () => {
    ok(await publishRate({ inputPerMTok: 7, outputPerMTok: 7 }, { currency: 'INR' }));
    const row = await call();
    assert.deepEqual([Number(row.costInrMicros), row.costCurrency, row.fxVersionId, row.costState], [7_700_000, 'INR', null, 'priced']);
  });

  test('the command-line report reads the saved cost', async () => {
    ok(await publishRate({ inputPerMTok: 3, outputPerMTok: 15 }));
    ok(await publishFx(90));
    await call();
    const report = await buildReport({ since: new Date(Date.now() - 3600000) });
    assert.equal(report.totals.costUsd, 4.5);
    assert.equal(report.pricing.complete, true);
  });
});

describe('publishing prices', () => {
  test('needs the password, a reason, a real price and a source, and is written to the audit log', async () => {
    assert.equal(codeOf(await publishRate({ inputPerMTok: 3 }, { password: 'wrong' })), 'PASSWORD_INCORRECT');
    assert.equal((await publishRate({ inputPerMTok: null })).status, 422);
    assert.equal((await publishRate({ inputPerMTok: -1 })).status, 422);
    assert.equal((await publishRate({ inputPerMTok: 0.0000000001 })).status, 422);
    assert.equal((await publishRate({ inputPerMTok: 3 }, { source: '' })).status, 422);
    assert.equal((await publishRate({ inputPerMTok: 3 }, { effectiveFrom: '2026-02-30' })).status, 422);
    assert.equal(await ProviderRateVersion.count(), 0);
    ok(await publishRate({ inputPerMTok: 3 }));
    const entry = await AdminAuditLog.findOne({ where: { action: 'costs.rate_published' } });
    assert.deepEqual([entry.reason, entry.newValue.inputPerMTok, entry.newValue.model], ['test', 3, 'anthropic/claude-sonnet-5']);
    await assert.rejects(ProviderRateVersion.update({ currency: 'INR' }, { where: {} }), /append-only/);
  });

  test('the roles that may look are not all allowed to change', async () => {
    const analyst = await admin('analyst');
    ok(await req(analyst, 'GET', '/providers/prices'));
    assert.equal((await publishRate({ inputPerMTok: 3 }, {}, analyst)).status, 403);
    const support = await admin('support_admin');
    assert.equal((await req(support, 'GET', '/providers/overview')).status, 403);
    ok(await publishRate({ inputPerMTok: 3 }, {}, await admin('finance_admin').catch(() => boss)));
  });

  test('a withdrawn price stops being used, once', async () => {
    const first = ok(await publishRate({ inputPerMTok: 3 }));
    const mistake = ok(await publishRate({ inputPerMTok: 300 }, { effectiveFrom: '2020-01-02' }));
    ok(await req(boss, 'POST', `/providers/versions/rate/${mistake.versionId}/withdraw`, sure()));
    assert.equal(codeOf(await req(boss, 'POST', `/providers/versions/rate/${mistake.versionId}/withdraw`, sure())), 'ALREADY_WITHDRAWN');
    const row = await call({ inputTokens: 1_000_000 });
    assert.equal(row.rateVersionId, first.versionId);
    const prices = ok(await req(boss, 'GET', '/providers/prices'));
    const model = prices.models.find((x) => x.provider === MODEL.provider && x.model === MODEL.model);
    assert.deepEqual([model.current.prices.inputPerMTok, model.history.map((v) => v.state)], [3, ['withdrawn', 'published']]);
    assert.ok(prices.models.some((x) => x.provider === 'fal' && x.current === null), 'models in use with no price are listed');
  });

  test('the screen shows the dollar rate in force and the ones to come', async () => {
    ok(await publishFx(88));
    const next = new Date(Date.now() + 40 * 86400000).toISOString().slice(0, 10);
    ok(await publishFx(95, { effectiveFrom: next }));
    const { fx } = ok(await req(boss, 'GET', '/providers/prices'));
    assert.deepEqual([fx.current.rate, fx.history.map((v) => v.state)], [88, ['upcoming', 'published']]);
  });
});

describe('filling in and correcting costs', () => {
  const check = async (scope) => ok(await req(boss, 'POST', '/providers/recalculate/preview', { from: '2020-01-01', scope }));
  const save = (scope, priceSet, extra = {}) => req(boss, 'POST', '/providers/recalculate', sure({ from: '2020-01-01', scope, priceSet, ...extra }));
  const recalc = async (scope, extra = {}) => save(scope, (await check(scope)).priceSet, extra);

  test('fills calls that had no cost, without touching the priced ones; "all" replaces estimates', async () => {
    const old = await event({ requestId: 'old' }); // recorded before costs were saved
    const typo = ok(await publishRate({ inputPerMTok: 300 })); // a typing mistake
    ok(await publishFx(1));
    const wrong = await call({ inputTokens: 1_000_000 });
    assert.equal(codeOf(await publishRate({ inputPerMTok: 3 })), 'DUPLICATE_DATE');
    ok(await req(boss, 'POST', `/providers/versions/rate/${typo.versionId}/withdraw`, sure()));
    ok(await publishRate({ inputPerMTok: 3 }));
    const preview = ok(await req(boss, 'POST', '/providers/recalculate/preview', { from: '2020-01-01', scope: 'unknown' }));
    assert.deepEqual([preview.calls, preview.changed, preview.nowPriced, preview.before, preview.after], [1, 1, 1, 0, 3]);
    await old.reload();
    assert.equal(old.costState, null, 'a preview changes nothing');
    assert.equal(codeOf(await recalc('unknown', { password: 'wrong' })), 'PASSWORD_INCORRECT');
    ok(await recalc('unknown'));
    await old.reload(); await wrong.reload();
    assert.deepEqual([Number(old.costMicros), Number(wrong.costMicros)], [3_000_000, 300_000_000]);
    const all = ok(await recalc('all'));
    assert.deepEqual([all.changed, all.before, all.after], [1, 303, 6]);
    await wrong.reload();
    assert.equal(Number(wrong.costMicros), 3_000_000);
    assert.equal(await AdminAuditLog.count({ where: { action: 'costs.recalculated' } }), 2);
    assert.equal(await AdminAuditLog.count({ where: { action: 'costs.recalculation_started' } }), 2);
  });

  test('saves only with the prices that were checked: any price or rate added or withdrawn since stops it, and nothing is touched', async () => {
    const rate = ok(await publishRate({ inputPerMTok: 3 })); const fx = ok(await publishFx(90));
    const old = await event({ requestId: 'old' });
    const changes = [
      () => publishRate({ inputPerMTok: 300 }, { effectiveFrom: '2021-01-01' }),
      () => publishRate({ inputPerMTok: 1 }, { model: 'another-model' }),
      () => publishFx(95, { effectiveFrom: '2021-01-01' }),
      () => req(boss, 'POST', `/providers/versions/rate/${rate.versionId}/withdraw`, sure()),
      () => req(boss, 'POST', `/providers/versions/fx/${fx.versionId}/withdraw`, sure()),
    ];
    for (const [i, change] of changes.entries()) {
      const { priceSet } = await check('all'); ok(await change());
      const r = await save('all', priceSet); assert.deepEqual([r.status, codeOf(r)], [409, 'STALE'], `change ${i}`); assert.match(r.json.error.message, /check again/);
    }
    await old.reload(); assert.equal(old.costState, null);
    assert.equal(await AdminAuditLog.count({ where: { action: ['costs.recalculation_started', 'costs.recalculated'] } }), 0);
    const again = await check('all'); assert.equal((await check('all')).priceSet, again.priceSet, 'the same prices, the same mark');
    ok(await save('all', again.priceSet)); await old.reload(); assert.deepEqual([old.costState, Number(old.costMicros)], ['priced', 300_000_000], 'by the price of 2021');
    for (const priceSet of [undefined, '', 'x'.repeat(32)]) assert.equal((await save('all', priceSet)).status, 422);
  });

  test('two at once: one runs, the other is told; a price published meanwhile does not get mixed in, and the answer says so', async () => {
    const first = ok(await publishRate({ inputPerMTok: 3 })); ok(await publishFx(1));
    for (let i = 0; i < 4500; i += 1500) await AiUsageEvent.bulkCreate(Array.from({ length: 1500 }, () => ({ organizationId: org.id, source: 'request', route: 'POST /x', requestId: 'r', kind: 'text', operation: 'test', ...MODEL, status: 'ok', inputTokens: 1_000_000, outputTokens: 0, createdAt: new Date() })));
    const { priceSet } = await check('all');
    const find = AiUsageEvent.findAll; let published = null; let other = null; let pages = 0;
    AiUsageEvent.findAll = async function paged(...a) { // after the first page is saved: a new price, and somebody else who starts too
      const rows = await find.apply(this, a); pages += 1;
      if (pages === 2) { published = await publishRate({ inputPerMTok: 300 }, { effectiveFrom: '2021-01-01' }); other = await save('all', priceSet); }
      return rows;
    };
    let result; try { result = ok(await save('all', priceSet)); } finally { AiUsageEvent.findAll = find; }
    ok(published); assert.deepEqual([other.status, codeOf(other)], [409, 'ALREADY_RUNNING']);
    assert.deepEqual([result.changed, result.pricesChanged], [4500, true]);
    assert.deepEqual((await AiUsageEvent.findAll({ attributes: ['rateVersionId'], group: ['rateVersionId'] })).map((r) => r.rateVersionId), [first.versionId], 'every call by the price that was checked');
    const after = ok(await recalc('all')); assert.deepEqual([after.changed, after.pricesChanged], [4500, false], 'free again, with the new price');
  });
});

describe('cost and margin', () => {
  const pay = (extra) => BillingPayment.create({ organizationId: org.id, provider: 'costtest', providerOrderId: `o${Math.random().toString(36).slice(2)}`, kind: 'plan', item: 'starter', months: 3, subtotalPaise: 300000, totalPaise: 354000, status: 'paid', paidAt: new Date(), buyer: {}, ...extra });

  test('the month shows cash received and the same money spread over the months it pays for, less refunds', async () => {
    const now = new Date();
    const lastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 10));
    const start = await providers.revenueOf(providers.monthRange()); // other tests may have left payments behind
    await pay({}); // ₹3,000 for three months, paid now: ₹1,000 belongs to this month
    await pay({ paidAt: lastMonth }); // last month's payment: no cash now, ₹1,000 still belongs here
    await pay({ kind: 'topup', item: 'pack_100', months: null, subtotalPaise: 50000, totalPaise: 59000 });
    const refunded = await pay({ status: 'refunded' });
    const invoice = await BillingInvoice.create({ organizationId: org.id, paymentId: refunded.id, number: `T${refunded.id}`, issuedAt: now, totalPaise: 354000, document: {} });
    await BillingCreditNote.create({ organizationId: org.id, invoiceId: invoice.id, paymentId: refunded.id, number: `CT${refunded.id}`, issuedAt: now, totalPaise: 354000, document: { line: { taxableValuePaise: 300000 } } });
    await event({ costState: 'priced', costInrMicros: 250_000_000 });
    await event({ costState: 'no_price' });
    await event({ status: 'error', costState: 'charge_unknown', inputTokens: null, outputTokens: null });
    const view = ok(await req(boss, 'GET', `/providers/overview?month=${month()}`));
    const added = Object.fromEntries(Object.keys(view.revenue).map((k) => [k, Math.round((view.revenue[k] - start[k]) * 100) / 100]));
    assert.deepEqual(added, { received: 6500, refunded: 3000, net: 3500, spread: 2500 });
    assert.deepEqual([view.calls, view.cost, view.unknownCalls, view.chargeUnknownCalls, view.complete], [3, 250, 1, 1, false]);
    const spread = view.revenue.spread;
    assert.deepEqual(view.margin, { amount: Math.round((spread - 250) * 100) / 100, percent: Math.round(((spread - 250) / spread) * 1000) / 10 });
    assert.equal(view.models[0].model, MODEL.model);
    assert.equal((await req(boss, 'GET', '/providers/overview?month=2026-13')).status, 422);
    // what a provider billed stands beside the estimate and changes no figure of it
    const bill = (reference, periodStart, periodEnd, amount = 12) => req(boss, 'POST', '/providers/invoices', sure({ provider: 'gemini', periodStart, periodEnd, amount, currency: 'USD', reference }));
    const seen = async (m) => ok(await req(boss, 'GET', `/providers/overview?month=${m}`)); const empty = await seen('2026-02'); assert.deepEqual(empty.invoiced, []);
    ok(await bill('FEB', '2026-02-01', '2026-02-28')); ok(await bill('Q1', '2026-01-01', '2026-03-31', 40)); ok(await bill('JAN', '2026-01-01', '2026-01-31')); const mistake = ok(await bill('WRONG', '2026-02-01', '2026-02-28'));
    ok(await req(boss, 'POST', `/providers/invoices/${mistake.invoiceId}/remove`, sure()));
    const feb = await seen('2026-02'); assert.deepEqual(feb.invoiced.map((i) => [i.reference, i.amount, i.currency, i.onlyThisMonth]), [['Q1', 40, 'USD', false], ['FEB', 12, 'USD', true]]);
    assert.deepEqual({ ...feb, invoiced: [] }, empty);
    assert.equal(ok(await req(boss, 'GET', '/providers/overview?month=2020-05')).margin, null, 'no money and no calls: no margin');
  });

  test('a month is added the calendar way', () => {
    assert.equal(providers.addMonths(new Date('2027-01-31T10:00:00Z'), 1).toISOString().slice(0, 10), '2027-02-28');
    assert.equal(providers.addMonths(new Date('2027-11-15T10:00:00Z'), 3).toISOString().slice(0, 10), '2028-02-15');
  });

  test('each action shows what a request costs us against what its credits sell for', async () => {
    const action = await CreditAction.findByPk('carousel_generate');
    // two requests, the first made of two calls
    await event({ requestId: 'a', actionKey: action.actionKey, costState: 'priced', costInrMicros: 4_000_000 });
    await event({ requestId: 'a', actionKey: action.actionKey, costState: 'priced', costInrMicros: 2_000_000 });
    await event({ requestId: 'b', actionKey: action.actionKey, costState: 'priced', costInrMicros: 10_000_000 });
    await event({ requestId: 'c', actionKey: action.actionKey, costState: 'no_price' });
    await event({ requestId: 'j', source: 'system', job: 'learning.refresh', costState: 'priced', costInrMicros: 1_500_000 });
    const view = ok(await req(boss, 'GET', '/providers/actions'));
    const row = view.actions.find((a) => a.key === action.actionKey);
    const cheapest = view.creditPrice.low;
    assert.ok(cheapest > 0);
    assert.deepEqual([row.requests, row.unpriced, row.typicalCost, row.highCost, row.credits], [3, 1, 8, 10, action.credits]);
    assert.ok(Math.abs(row.earnsAtLeast - action.credits * cheapest) < 0.5);
    assert.equal(row.losesMoney, row.earnsAtLeast < 10);
    assert.deepEqual(view.jobs, [{ job: 'learning.refresh', calls: 1, cost: 1.5, complete: true }]);
    const plan = await Plan.findOne({ where: { slug: 'starter' } });
    assert.ok(cheapest <= plan.pricePaise / plan.monthlyCredits / 100);
  });
});

describe('provider invoices', () => {
  const today = () => new Date().toISOString().slice(0, 10);
  const add = (extra = {}) => req(boss, 'POST', '/providers/invoices', sure({ provider: 'anthropic', periodStart: today(), periodEnd: today(), amount: 10, currency: 'USD', reference: 'INV-1', ...extra }));

  test('is compared with what the saved costs add up to, in its own currency', async () => {
    ok(await publishRate({ inputPerMTok: 3, outputPerMTok: 15 }));
    ok(await publishFx(90));
    await call();
    await call();
    await call({}, { status: 'error' });
    await event({ costState: null });
    ok(await add());
    assert.equal(codeOf(await add()), 'DUPLICATE_INVOICE');
    assert.equal((await add({ reference: 'INV-2', periodEnd: '2020-01-01' })).status, 422);
    ok(await add({ reference: 'INR-1', currency: 'INR', amount: 800 }));
    const list = ok(await req(boss, 'GET', '/providers/invoices'));
    const usd = list.invoices.find((i) => i.reference === 'INV-1');
    assert.deepEqual([usd.estimated, usd.difference, usd.differencePercent, usd.calls, usd.unknownCalls, usd.chargeUnknownCalls], [9, 1, 10, 4, 1, 1]);
    const inr = list.invoices.find((i) => i.reference === 'INR-1');
    assert.deepEqual([inr.estimated, inr.difference], [810, -10]);
    ok(await req(boss, 'POST', `/providers/invoices/${usd.id}/remove`, sure()));
    assert.equal((await req(boss, 'POST', `/providers/invoices/${usd.id}/remove`, sure())).status, 404);
    assert.equal(ok(await req(boss, 'GET', '/providers/invoices')).invoices.length, 1);
    ok(await add()); // a removed one may be entered again, correctly
  });
});

test('recording and pricing calls never takes a credit', async () => {
  const before = await CreditTransaction.count();
  await call();
  assert.equal(await CreditTransaction.count(), before);
});
