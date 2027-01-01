// AI Provider & Cost: the providers' prices and the exchange rate, what the AI calls cost, what that leaves from the money taken, and a check against
// the providers' invoices. This is our own cost accounting: nothing here changes what a customer is charged or their credits.
const crypto = require('crypto');
const { Op, QueryTypes } = require('sequelize');
const m = require('../../models');
const env = require('../../config/env');
const AppError = require('../../errors/AppError');
const access = require('./access.service');
const { record } = require('./pricing.service');
const costing = require('../metering/costing');
const rateCard = require('../metering/rateCard');
const { buildReport } = require('../metering/aiCostReport');

const DAY = 86400000;
const FIELDS = { inputPerMTok: 'Input, per million tokens', outputPerMTok: 'Output, per million tokens', cachedInputPerMTok: 'Cached input, per million tokens', perImage: 'Per picture', perVideo: 'Per video', perMillionCharacters: 'Speech, per million characters' };
const CURRENCIES = ['USD', 'INR'];
const invalid = (message) => new AppError(message, 422, 'VALIDATION_ERROR');
const money = (micros) => (micros === null || micros === undefined ? null : Math.round(Number(micros) / 1e4) / 100); // micros -> units, to 2 places
const rupeesOfPaise = (paise) => Math.round(paise) / 100;

// ---- periods (UTC, the way providers bill) ------------------------------------------------------------------------------------------------------------
const thisMonth = () => new Date().toISOString().slice(0, 7);
const monthRange = (month = thisMonth()) => {
  const [y, mo] = month.split('-').map(Number);
  return { month, since: new Date(Date.UTC(y, mo - 1, 1)), until: new Date(Date.UTC(y, mo, 1)) };
};
// the same day n months later, kept inside that month (31 January + 1 month is the end of February)
const addMonths = (date, n) => {
  const d = new Date(date);
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d.getUTCDate(), last));
  return target;
};

// ---- money taken --------------------------------------------------------------------------------------------------------------------------------------
// Cash: what was paid in the month, less what was refunded in it. Spread: each paid term shared over its months (less its refunds), top-ups in the month
// they were bought. Both are before GST.
const revenueOf = async ({ since, until }) => {
  const payments = await m.BillingPayment.findAll({
    where: { status: ['paid', 'refunded'], paidAt: { [Op.lt]: until, [Op.gte]: addMonths(since, -60) } },
    attributes: ['id', 'kind', 'months', 'subtotalPaise', 'paidAt'], raw: true,
  });
  const notes = await m.BillingCreditNote.findAll({ attributes: ['paymentId', 'issuedAt', 'document'], where: { issuedAt: { [Op.gte]: addMonths(since, -60) } } });
  const taxable = (n) => Number((typeof n.document === 'string' ? JSON.parse(n.document) : n.document)?.line?.taxableValuePaise) || 0;
  const refundedFor = new Map();
  for (const n of notes) refundedFor.set(Number(n.paymentId), (refundedFor.get(Number(n.paymentId)) || 0) + taxable(n));
  const terms = await m.SubscriptionTerm.findAll({ where: { paymentId: { [Op.ne]: null } }, attributes: ['paymentId', 'startsAt'], raw: true });
  const startOf = new Map(terms.map((t) => [Number(t.paymentId), t.startsAt]));
  const inMonth = (d) => d >= since && d < until;

  const received = payments.filter((p) => inMonth(new Date(p.paidAt))).reduce((sum, p) => sum + p.subtotalPaise, 0);
  const refunded = notes.filter((n) => inMonth(new Date(n.issuedAt))).reduce((sum, n) => sum + taxable(n), 0);
  let spread = 0;
  for (const p of payments) {
    const net = Math.max(0, p.subtotalPaise - (refundedFor.get(Number(p.id)) || 0));
    if (p.kind !== 'plan') { if (inMonth(new Date(p.paidAt))) spread += net; continue; }
    const months = p.months || 1;
    const start = startOf.get(Number(p.id)) || p.paidAt;
    for (let i = 0; i < months; i += 1) if (inMonth(addMonths(start, i))) spread += net / months;
  }
  return { received: rupeesOfPaise(received), refunded: rupeesOfPaise(refunded), net: rupeesOfPaise(received - refunded), spread: rupeesOfPaise(spread) };
};

// ---- what the calls cost -------------------------------------------------------------------------------------------------------------------------------
const byModelRows = (since, until) => m.sequelize.query(`
  SELECT provider, model, kind, COUNT(*) AS calls, SUM(status = 'error') AS errors,
    SUM(COALESCE(input_tokens, 0)) AS inputTokens, SUM(COALESCE(output_tokens, 0)) AS outputTokens, SUM(COALESCE(images, 0)) AS images,
    SUM(COALESCE(videos, 0)) AS videos, SUM(COALESCE(characters, 0)) AS characters,
    SUM(cost_inr_micros) AS inrMicros,
    SUM(cost_state IS NULL) AS neverPriced, SUM(cost_state = 'no_price') AS noPrice, SUM(cost_state = 'no_fx') AS noFx,
    SUM(cost_state = 'unreported') AS unreported, SUM(cost_state = 'charge_unknown') AS chargeUnknown
  FROM ai_usage_events WHERE created_at >= :since AND created_at < :until
  GROUP BY provider, model, kind ORDER BY inrMicros DESC, calls DESC`, { replacements: { since, until }, type: QueryTypes.SELECT });

const UNKNOWN = ['neverPriced', 'noPrice', 'noFx', 'unreported'];
const NUMBERS = ['calls', 'errors', 'inputTokens', 'outputTokens', 'images', 'videos', 'characters', 'chargeUnknown', ...UNKNOWN];

const overview = async ({ month } = {}) => {
  const range = monthRange(month);
  const rows = (await byModelRows(range.since, range.until)).map((r) => {
    const out = { provider: r.provider || 'unknown', model: r.model || 'unknown', kind: r.kind, cost: money(r.inrMicros), inrMicros: Number(r.inrMicros) || 0 };
    for (const k of NUMBERS) out[k] = Number(r[k]) || 0;
    out.unknown = UNKNOWN.reduce((n, k) => n + out[k], 0);
    return out;
  });
  const total = (k) => rows.reduce((n, r) => n + r[k], 0);
  const cost = money(total('inrMicros'));
  const unknownCalls = total('unknown');
  const revenue = await revenueOf(range);
  const margin = revenue.spread > 0 ? { amount: Math.round((revenue.spread - cost) * 100) / 100, percent: Math.round(((revenue.spread - cost) / revenue.spread) * 1000) / 10 } : null;
  return {
    month: range.month,
    calls: total('calls'),
    errors: total('errors'),
    cost,
    unknownCalls,
    chargeUnknownCalls: total('chargeUnknown'),
    reasons: { neverPriced: total('neverPriced'), noPrice: total('noPrice'), noFx: total('noFx'), unreported: total('unreported') },
    complete: unknownCalls === 0,
    models: rows.map(({ inrMicros, ...r }) => r),
    revenue,
    margin,
  };
};

// What one credit sells for, before GST, from what is on sale now: the cheapest and the dearest way to buy it.
const creditPrices = async () => {
  const each = [];
  for (const p of await m.Plan.findAll({ where: { isActive: true } })) {
    if (!p.pricePaise || !p.monthlyCredits) continue;
    const terms = Array.isArray(p.termOptions) && p.termOptions.length ? p.termOptions : [{ discountPercent: 0 }];
    for (const t of terms) each.push((p.pricePaise * (100 - (Number(t.discountPercent) || 0))) / 100 / p.monthlyCredits / 100);
  }
  for (const pack of await m.CreditPack.findAll({ where: { isActive: true } })) if (pack.credits) each.push(pack.pricePaise / pack.credits / 100);
  return each.length ? { low: Math.min(...each), high: Math.max(...each) } : null;
};

const savedRupees = (row) => {
  if (row.costState === 'priced') return { micros: Number(row.costInrMicros), state: 'priced' };
  if (row.costState === 'charge_unknown') return { micros: 0, state: 'failed_no_usage' };
  return { micros: null, state: row.costState === 'unreported' ? 'unreported' : 'no_price' };
};

// What each kind of action costs us, next to what its credits sell for.
const actions = async ({ month } = {}) => {
  const range = monthRange(month);
  const report = await buildReport({ since: range.since, until: range.until, price: savedRupees, columns: ['costInrMicros', 'costState'] });
  const credit = await creditPrices();
  const labels = new Map((await m.CreditAction.findAll()).map((a) => [a.actionKey, a.label]));
  const two = (n) => (n === null || n === undefined ? null : Math.round(n * 100) / 100);
  return {
    month: range.month,
    creditPrice: credit ? { low: two(credit.low), high: two(credit.high) } : null,
    actions: report.byCreditAction.map((a) => {
      const earns = credit && a.credits ? a.credits * credit.low : null;
      const typical = a.costPerRequestMedianUsd; // rupees here: the report was given rupee costs
      return {
        key: a.action,
        label: labels.get(a.action) || a.action,
        credits: a.credits,
        requests: a.requests,
        unpriced: a.unpricedRequests,
        typicalCost: two(typical),
        highCost: two(a.costPerRequestP90Usd),
        earnsAtLeast: two(earns),
        marginPercent: earns && typical !== null ? Math.round(((earns - typical) / earns) * 1000) / 10 : null,
        losesMoney: !!(earns && a.costPerRequestP90Usd !== null && a.costPerRequestP90Usd > earns),
        confidence: a.confidence,
      };
    }),
    jobs: report.byJob.map((j) => ({ job: j.job, calls: j.calls, cost: two(j.costUsd), complete: j.costKnownForAllCalls })),
  };
};

// ---- provider prices and the exchange rate ---------------------------------------------------------------------------------------------------------------
const configured = () => [
  { provider: env.ai.provider, model: env.ai.model, use: 'Text' },
  { provider: env.image.provider, model: env.image.model, use: 'Pictures' },
  { provider: 'google-tts', model: 'en-US-Standard-D', use: 'Voiceover' },
  { provider: 'fal', model: env.fal.videoModel, use: 'Video' },
];
const pricesOf = (rates) => Object.fromEntries(Object.keys(FIELDS).filter((k) => typeof rates?.[k] === 'number').map((k) => [k, rates[k]]));
const versionView = (v, gone, now) => ({
  id: v.id, effectiveFrom: v.effectiveFrom, currency: v.currency, prices: pricesOf(v.rates), source: v.sourceRef, createdAt: v.createdAt,
  state: gone.has(v.id) ? 'withdrawn' : v.effectiveFrom > now ? 'upcoming' : 'published',
});

const prices = async () => {
  const now = new Date();
  const book = await costing.book();
  const gone = (kind) => m.PriceVersionEvent.findAll({ where: { kind, event: 'cancelled' } }).then((rows) => new Set(rows.map((r) => r.versionId)));
  const [goneRates, goneFx] = [await gone('rate'), await gone('fx')];
  const allRates = await m.ProviderRateVersion.findAll({ order: [['effectiveFrom', 'DESC'], ['id', 'DESC']] });

  const seen = await m.sequelize.query('SELECT provider, model, MAX(created_at) AS lastUsed, SUM(created_at >= :from) AS recent FROM ai_usage_events WHERE provider IS NOT NULL AND model IS NOT NULL GROUP BY provider, model',
    { replacements: { from: new Date(now.getTime() - 30 * DAY) }, type: QueryTypes.SELECT });
  const list = new Map();
  const add = (provider, model, extra = {}) => {
    const key = `${provider}/${model}`;
    list.set(key, { provider, model, use: null, recentCalls: 0, ...list.get(key), ...extra });
  };
  for (const c of configured()) add(c.provider, c.model, { use: c.use });
  for (const s of seen) add(s.provider, s.model, { recentCalls: Number(s.recent) || 0 });
  for (const v of allRates) add(v.provider, v.model);

  const models = [...list.values()].map((item) => {
    const found = book.ratesFor({ provider: item.provider, model: item.model }, now);
    const priced = found && Object.keys(pricesOf(found.rates)).length > 0;
    return {
      ...item,
      current: priced ? { versionId: found.versionId, currency: found.currency, prices: pricesOf(found.rates) } : null,
      history: allRates.filter((v) => v.provider === item.provider && v.model === item.model).map((v) => versionView(v, goneRates, now)),
    };
  }).sort((a, b) => Number(!!b.use) - Number(!!a.use) || b.recentCalls - a.recentCalls || a.model.localeCompare(b.model));

  const fxRows = await m.FxRateVersion.findAll({ order: [['effectiveFrom', 'DESC'], ['id', 'DESC']] });
  const currentFx = book.fxFor('USD', now);
  return {
    models,
    fields: FIELDS,
    currencies: CURRENCIES,
    fx: {
      current: currentFx ? { rate: currentFx.rate, versionId: currentFx.versionId } : null,
      history: fxRows.map((v) => ({ id: v.id, rate: Number(v.rate), effectiveFrom: v.effectiveFrom, source: v.sourceRef, createdAt: v.createdAt, state: goneFx.has(v.id) ? 'withdrawn' : v.effectiveFrom > now ? 'upcoming' : 'published' })),
    },
  };
};

const dayStart = (day) => {
  const d = new Date(`${day}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== day) throw invalid('That is not a date.');
  if (d.getTime() > Date.now() + 366 * DAY || d.getUTCFullYear() < 2020) throw invalid('Choose a date from 2020 to a year from now.');
  return d;
};

// One price in use per model and day, one rate per day, one entry per invoice. A withdrawn one does not count, so `attempt` numbers the entries of the same thing and the
// database refuses two with the same number: that is what stops two people who save at the same moment.
const nextAttempt = async (rows, withdrawn, error) => {
  if (rows.some((r) => !withdrawn.has(r.id))) throw error();
  return rows.length;
};
const onlyOne = (error, work) => m.sequelize.transaction(work).catch((err) => { if (err.name === 'SequelizeUniqueConstraintError') throw error(); throw err; });
const withdrawnOf = async (kind, transaction) => new Set((await m.PriceVersionEvent.findAll({ where: { kind, event: 'cancelled' }, transaction })).map((e) => e.versionId));
const sameDay = (what) => () => new AppError(`There is already ${what} from that date. Withdraw it first, then add the new one.`, 409, 'DUPLICATE_DATE');

const publishRate = async (actor, input) => {
  await access.assertPassword(actor.user.id, input.password);
  const rates = pricesOf(input.prices);
  if (!Object.keys(rates).length) throw invalid('Enter at least one price.');
  for (const [k, v] of Object.entries(rates)) if (rateCard.nano(v) === null) throw invalid(`${FIELDS[k]}: use a number with at most 9 decimal places.`);
  const effectiveFrom = dayStart(input.effectiveFrom);
  const taken = sameDay('a price for this model');
  const id = await onlyOne(taken, async (transaction) => {
    const attempt = await nextAttempt(await m.ProviderRateVersion.findAll({ where: { provider: input.provider, model: input.model, effectiveFrom }, transaction }), await withdrawnOf('rate', transaction), taken);
    const before = (await costing.book({ transaction })).ratesFor({ provider: input.provider, model: input.model }, effectiveFrom);
    const row = await m.ProviderRateVersion.create({ provider: input.provider, model: input.model, rates, currency: input.currency, sourceRef: input.source, effectiveFrom, attempt, source: 'admin', createdBy: actor.user.id }, { transaction });
    await record(actor, {
      action: 'costs.rate_published', entityType: 'provider_rate', entityId: row.id, reason: input.reason,
      previous: before ? { currency: before.currency, ...pricesOf(before.rates) } : null,
      next: { model: `${input.provider}/${input.model}`, currency: input.currency, ...rates, from: input.effectiveFrom, source: input.source },
    }, { transaction });
    return row.id;
  });
  return { versionId: id };
};

const publishFx = async (actor, input) => {
  await access.assertPassword(actor.user.id, input.password);
  const effectiveFrom = dayStart(input.effectiveFrom);
  const taken = sameDay('a rate');
  const id = await onlyOne(taken, async (transaction) => {
    const attempt = await nextAttempt(await m.FxRateVersion.findAll({ where: { base: 'USD', quote: 'INR', effectiveFrom }, transaction }), await withdrawnOf('fx', transaction), taken);
    const before = (await costing.book({ transaction })).fxFor('USD', effectiveFrom);
    const row = await m.FxRateVersion.create({ base: 'USD', quote: 'INR', rate: input.rate, sourceRef: input.source, effectiveFrom, attempt, source: 'admin', createdBy: actor.user.id }, { transaction });
    await record(actor, {
      action: 'costs.fx_published', entityType: 'fx_rate', entityId: row.id, reason: input.reason,
      previous: before ? { rupeesPerDollar: before.rate } : null, next: { rupeesPerDollar: input.rate, from: input.effectiveFrom, source: input.source },
    }, { transaction });
    return row.id;
  });
  return { versionId: id };
};

// Takes a published price or rate out of use (a mistake, or an announced change that did not happen). Costs already saved keep it until recalculated.
const withdraw = async (actor, kind, versionId, { reason, password }) => {
  await access.assertPassword(actor.user.id, password);
  const Model = kind === 'rate' ? m.ProviderRateVersion : m.FxRateVersion;
  const row = await Model.findByPk(versionId);
  if (!row) throw new AppError('That price was not found.', 404, 'NOT_FOUND');
  try {
    await m.sequelize.transaction(async (transaction) => {
      await m.PriceVersionEvent.create({ kind, versionId: row.id, event: 'cancelled', actorUserId: actor.user.id }, { transaction });
      await record(actor, {
        action: kind === 'rate' ? 'costs.rate_withdrawn' : 'costs.fx_withdrawn', entityType: kind === 'rate' ? 'provider_rate' : 'fx_rate', entityId: row.id, reason,
        previous: kind === 'rate' ? { model: `${row.provider}/${row.model}`, currency: row.currency, ...pricesOf(row.rates) } : { rupeesPerDollar: Number(row.rate) },
      }, { transaction });
    });
  } catch (err) {
    if (err.name === 'SequelizeUniqueConstraintError') throw new AppError('That price has already been withdrawn.', 409, 'ALREADY_WITHDRAWN');
    throw err;
  }
  return { withdrawn: true };
};

// ---- filling in and correcting saved costs -----------------------------------------------------------------------------------------------------------------
const COST_COLUMNS = ['costMicros', 'costCurrency', 'costInrMicros', 'costState', 'rateVersionId', 'fxVersionId'];
const USAGE = ['id', 'createdAt', 'provider', 'model', 'servedModel', 'kind', 'status', 'inputTokens', 'outputTokens', 'cachedTokens', 'images', 'videos', 'characters'];
const FILLABLE = [null, 'no_price', 'no_fx'];
const same = (a, b) => COST_COLUMNS.every((c) => (a[c] === null || a[c] === undefined ? null : String(a[c])) === (b[c] === null ? null : String(b[c])));

// Names the exact prices and rates a check was made with. A published one is never edited, so which ones are in use says everything: adding or withdrawing one changes this.
const priceSetOf = (book) => crypto.createHash('sha256').update(JSON.stringify([book.rates, book.fx].map((l) => l.map((v) => v.id).sort((a, b) => a - b)))).digest('hex').slice(0, 32);

// scope 'unknown': only calls with no rupee cost yet. 'all': every call from that day, replacing saved estimates (to correct a wrong price).
const recalculate = async ({ from, scope }, { apply, book }) => {
  const since = dayStart(from);
  const where = { createdAt: { [Op.gte]: since }, ...(scope === 'unknown' ? { [Op.or]: FILLABLE.map((s) => ({ costState: s })) } : {}) };
  const out = { calls: 0, changed: 0, nowPriced: 0, stillUnknown: 0, becameUnknown: 0, beforeMicros: 0, afterMicros: 0 };
  let last = 0;
  for (;;) {
    const rows = await m.AiUsageEvent.findAll({ where: { ...where, id: { [Op.gt]: last } }, attributes: [...USAGE, ...COST_COLUMNS], order: [['id', 'ASC']], limit: 2000, raw: true });
    if (!rows.length) break;
    last = rows[rows.length - 1].id;
    const changes = [];
    for (const row of rows) {
      const next = book.costOf(row, new Date(row.createdAt));
      out.calls += 1;
      out.beforeMicros += Number(row.costInrMicros) || 0;
      out.afterMicros += next.costInrMicros || 0;
      if (next.costState === 'priced' && row.costState !== 'priced') out.nowPriced += 1;
      if (next.costState !== 'priced' && next.costState !== 'charge_unknown') out.stillUnknown += 1;
      if (row.costState === 'priced' && next.costState !== 'priced') out.becameUnknown += 1;
      if (!same(row, next)) { out.changed += 1; changes.push([row.id, next]); }
    }
    if (apply && changes.length) {
      await m.sequelize.transaction(async (transaction) => {
        for (const [id, next] of changes) await m.AiUsageEvent.update(next, { where: { id }, transaction });
      });
    }
  }
  const { beforeMicros, afterMicros, ...counts } = out;
  return { ...counts, before: money(beforeMicros), after: money(afterMicros) };
};

const previewRecalculate = async (input) => {
  const book = await costing.book();
  return { ...await recalculate(input, { apply: false, book }), priceSet: priceSetOf(book) };
};

// One at a time, on any server: two at once with different prices would leave a mixture. The database gives the lock back by itself if the server stops.
const alone = (work) => m.sequelize.transaction(async (transaction) => {
  const name = `${m.sequelize.config.database}:ai-costs`.slice(-64);
  const ask = async (sql) => (await m.sequelize.query(sql, { replacements: { name }, transaction, type: QueryTypes.SELECT }))[0].got;
  if (Number(await ask('SELECT GET_LOCK(:name, 0) AS got')) !== 1) throw new AppError('Costs are being recalculated at this moment. Try again when that is done.', 409, 'ALREADY_RUNNING');
  try { return await work(); } finally { await ask('SELECT RELEASE_LOCK(:name) AS got').catch(() => {}); }
});

const applyRecalculate = async (actor, input) => {
  await access.assertPassword(actor.user.id, input.password);
  return alone(async () => {
    // the same prices that were checked, and those same ones to the end, whatever is published meanwhile
    const book = await costing.book();
    if (priceSetOf(book) !== input.priceSet) throw new AppError('A price or the exchange rate has changed since you checked, so nothing was saved. Close this and check again.', 409, 'STALE');
    // the intention is on record before any cost is touched, and the outcome after it
    const about = { from: input.from, calls: input.scope === 'all' ? 'all from that day' : 'only those with no cost' };
    await record(actor, { action: 'costs.recalculation_started', entityType: 'ai_costs', entityId: input.from, reason: input.reason, next: about });
    const result = await recalculate(input, { apply: true, book });
    await record(actor, {
      action: 'costs.recalculated', entityType: 'ai_costs', entityId: input.from, reason: input.reason,
      previous: { cost: result.before }, next: { cost: result.after, changed: result.changed, ...about },
    });
    return { ...result, pricesChanged: priceSetOf(await costing.book()) !== input.priceSet };
  });
};

// ---- provider invoices ---------------------------------------------------------------------------------------------------------------------------------
const estimateFor = async (invoice) => {
  const since = dayStart(invoice.periodStart);
  const until = new Date(dayStart(invoice.periodEnd).getTime() + DAY);
  const [row] = await m.sequelize.query(`
    SELECT COUNT(*) AS calls,
      SUM(CASE WHEN :currency = 'INR' THEN cost_inr_micros WHEN cost_currency = :currency THEN cost_micros END) AS micros,
      SUM(CASE WHEN cost_state = 'charge_unknown' THEN 0 WHEN :currency = 'INR' THEN cost_inr_micros IS NULL ELSE (cost_micros IS NULL OR cost_currency <> :currency) END) AS unknown,
      SUM(cost_state = 'charge_unknown') AS chargeUnknown
    FROM ai_usage_events WHERE provider = :provider AND created_at >= :since AND created_at < :until`,
  { replacements: { provider: invoice.provider, currency: invoice.currency, since, until }, type: QueryTypes.SELECT });
  return { calls: Number(row.calls) || 0, micros: Number(row.micros) || 0, unknownCalls: Number(row.unknown) || 0, chargeUnknownCalls: Number(row.chargeUnknown) || 0 };
};

const removedInvoices = () => withdrawnOf('invoice');

const invoices = async () => {
  const gone = await removedInvoices();
  const rows = (await m.ProviderInvoice.findAll({ order: [['periodStart', 'DESC'], ['id', 'DESC']], limit: 200 })).filter((r) => !gone.has(r.id));
  const providers = await m.sequelize.query('SELECT DISTINCT provider FROM ai_usage_events WHERE provider IS NOT NULL', { type: QueryTypes.SELECT });
  return {
    providers: [...new Set([...configured().map((c) => c.provider), ...providers.map((p) => p.provider)])].sort(),
    currencies: CURRENCIES,
    invoices: await Promise.all(rows.map(async (r) => {
      const estimate = await estimateFor(r);
      const amount = money(r.amountMicros);
      const estimated = money(estimate.micros);
      return {
        id: r.id, provider: r.provider, periodStart: r.periodStart, periodEnd: r.periodEnd, currency: r.currency, reference: r.invoiceRef,
        amount, estimated,
        difference: Math.round((amount - estimated) * 100) / 100,
        differencePercent: amount ? Math.round(((amount - estimated) / amount) * 1000) / 10 : null,
        calls: estimate.calls, unknownCalls: estimate.unknownCalls, chargeUnknownCalls: estimate.chargeUnknownCalls,
      };
    })),
  };
};

// What the providers billed for a period that touches this month, in their own currency. Shown beside the estimate and never added to it.
const invoicedIn = async ({ month } = {}) => {
  const { since, until } = monthRange(month);
  const [first, last] = [since.toISOString().slice(0, 10), new Date(until.getTime() - DAY).toISOString().slice(0, 10)];
  const gone = await removedInvoices();
  return (await m.ProviderInvoice.findAll({ where: { periodStart: { [Op.lte]: last }, periodEnd: { [Op.gte]: first } }, order: [['provider', 'ASC'], ['periodStart', 'ASC'], ['id', 'ASC']] })).filter((r) => !gone.has(r.id))
    .map((r) => ({ id: r.id, provider: r.provider, reference: r.invoiceRef, amount: money(r.amountMicros), currency: r.currency, periodStart: r.periodStart, periodEnd: r.periodEnd, onlyThisMonth: r.periodStart >= first && r.periodEnd <= last }));
};

const addInvoice = async (actor, input) => {
  await access.assertPassword(actor.user.id, input.password);
  const start = dayStart(input.periodStart);
  const end = dayStart(input.periodEnd);
  if (end < start) throw invalid('The period ends before it starts.');
  if (end - start > 366 * DAY) throw invalid('An invoice period is at most a year.');
  const taken = () => new AppError('That invoice is already entered.', 409, 'DUPLICATE_INVOICE');
  const id = await onlyOne(taken, async (transaction) => {
    const attempt = await nextAttempt(await m.ProviderInvoice.findAll({ where: { provider: input.provider, invoiceRef: input.reference }, transaction }), await withdrawnOf('invoice', transaction), taken);
    const row = await m.ProviderInvoice.create({ provider: input.provider, periodStart: input.periodStart, periodEnd: input.periodEnd, amountMicros: Math.round(input.amount * 1e6), currency: input.currency, invoiceRef: input.reference, attempt, createdBy: actor.user.id }, { transaction });
    await record(actor, {
      action: 'costs.invoice_added', entityType: 'provider_invoice', entityId: row.id, reason: input.reason,
      next: { provider: input.provider, reference: input.reference, from: input.periodStart, to: input.periodEnd, amount: input.amount, currency: input.currency },
    }, { transaction });
    return row.id;
  });
  return { invoiceId: id };
};

const removeInvoice = async (actor, invoiceId, { reason, password }) => {
  await access.assertPassword(actor.user.id, password);
  const row = await m.ProviderInvoice.findByPk(invoiceId);
  if (!row || (await removedInvoices()).has(row.id)) throw new AppError('Invoice not found.', 404, 'NOT_FOUND');
  await m.sequelize.transaction(async (transaction) => {
    await m.PriceVersionEvent.create({ kind: 'invoice', versionId: row.id, event: 'cancelled', actorUserId: actor.user.id }, { transaction });
    await record(actor, {
      action: 'costs.invoice_removed', entityType: 'provider_invoice', entityId: row.id, reason,
      previous: { provider: row.provider, reference: row.invoiceRef, amount: money(row.amountMicros), currency: row.currency },
    }, { transaction });
  });
  return { removed: true };
};

module.exports = { overview, actions, prices, publishRate, publishFx, withdraw, previewRecalculate, applyRecalculate, invoices, invoicedIn, addInvoice, removeInvoice, revenueOf, monthRange, addMonths, FIELDS };
