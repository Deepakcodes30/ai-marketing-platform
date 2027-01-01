// While the existing tables are still what billing reads, every difference from the latest version becomes a new version. That builds history from now on
// (whoever edits: script, command line or plan route) and fills the versions the first time from the LIVE database. Also keeps purchase snapshots.
const { Op } = require('sequelize');
const m = require('../../models');
const env = require('../../config/env');
const audit = require('./audit');
const resolver = require('./resolver');

const EPOCH = new Date('2000-01-01T00:00:00Z'); // the first version applies to any earlier moment
const MONTHS = [1, 3, 6, 12];
// Compared with object keys sorted: MySQL stores JSON objects in its own key order, which must not look like a change.
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' && !(v instanceof Date) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const same = (a, b) => JSON.stringify(sorted(a ?? null)) === JSON.stringify(sorted(b ?? null));
const wholeSecond = (d) => new Date(Math.floor(d.getTime() / 1000) * 1000); // the columns hold whole seconds; MySQL would round up otherwise

const currentRows = async () => {
  const [actions, plans, packs] = await Promise.all([
    m.CreditAction.findAll(), m.Plan.findAll({ include: [{ model: m.Feature, as: 'features' }] }), m.CreditPack.findAll(),
  ]);
  return {
    actions: actions.map((a) => ({ key: { actionKey: a.actionKey }, values: { credits: a.credits, unit: 'per_request', label: a.label, isActive: !!a.isActive } })),
    plans: plans.map((p) => ({ key: { planId: p.id }, values: { planSlug: p.slug || `plan-${p.id}`, pricePaise: p.pricePaise ?? null, monthlyCredits: p.monthlyCredits ?? null, trialDays: p.trialDays ?? null, limits: p.limits ?? null, features: (p.features || []).map((f) => f.key).sort() } })),
    packs: packs.map((p) => ({ key: { packId: p.id }, values: { slug: p.slug, credits: p.credits, pricePaise: p.pricePaise ?? null, isActive: !!p.isActive } })),
    policies: [{ key: {}, values: { policies: { monthlyExpiry: 'first_of_month_utc', topupValidDays: env.payments.topupValidDays, termMonths: MONTHS } } }],
  };
};
const MODELS = () => ({ actions: m.ActionPriceVersion, plans: m.PlanVersion, packs: m.PackVersion, policies: m.CreditPolicyVersion });

// -> [{ kind, key, previous, next }] : what differs between the live tables and the latest versions
const differences = async (at = new Date()) => {
  const rows = await currentRows();
  const out = [];
  for (const [kind, Model] of Object.entries(MODELS())) {
    for (const { key, values } of rows[kind]) {
      const last = await Model.findOne({ where: { ...key, effectiveFrom: { [Op.lte]: at } }, order: [['effectiveFrom', 'DESC'], ['id', 'DESC']] });
      const previous = last && Object.fromEntries(Object.keys(values).map((f) => [f, last[f]]));
      if (!last || Object.keys(values).some((f) => !same(previous[f], values[f]))) out.push({ kind, key, previous, next: values });
    }
  }
  return out;
};

const mirror = async (now = new Date()) => {
  const at = wholeSecond(now);
  const changed = await differences(at);
  const firstTime = new Set();
  for (const [kind, Model] of Object.entries(MODELS())) if (!(await Model.count())) firstTime.add(kind);
  for (const c of changed) {
    await m.sequelize.transaction(async (transaction) => {
      const row = await MODELS()[c.kind].create({ ...c.key, ...c.next, effectiveFrom: firstTime.has(c.kind) ? EPOCH : at, source: firstTime.has(c.kind) ? 'backfill' : 'mirror', createdBy: null }, { transaction });
      await audit.record({ actorLabel: 'system:mirror', action: firstTime.has(c.kind) ? 'pricing.backfilled' : 'pricing.version_added', entityType: c.kind, entityId: Object.values(c.key)[0] ?? 'policies', previous: c.previous, next: c.next }, { transaction });
    });
  }
  return changed.length;
};

const actionCostsAt = async (at) => {
  const rows = await m.ActionPriceVersion.findAll({ where: { effectiveFrom: { [Op.lte]: at } }, order: [['effectiveFrom', 'ASC'], ['id', 'ASC']] });
  return Object.fromEntries(rows.map((r) => [r.actionKey, { credits: r.credits, unit: r.unit }])); // the last one wins
};

const writeTerm = async ({ organizationId, planId, paymentId, months, startsAt, endsAt, asOf, source }) => {
  const version = await resolver.planPrice(planId, asOf);
  if (!version) return null;
  try {
    return await m.SubscriptionTerm.create({
      organizationId, planId, planVersionId: version.id, paymentId, months, startsAt, endsAt, source,
      monthlyCredits: version.monthlyCredits, pricePaise: version.pricePaise, limits: version.limits, features: version.features, actionCosts: await actionCostsAt(asOf),
    });
  } catch (err) {
    if (err.name === 'SequelizeUniqueConstraintError') return null; // already captured
    throw err;
  }
};

const addMonths = (d, n) => { const x = new Date(d); const day = x.getUTCDate(); x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() + n); x.setUTCDate(Math.min(day, new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate())); return x; };

// Plan purchases delivered since pricing history began that have no snapshot yet, in the order they were paid.
const uncaptured = async (where = {}) => {
  const first = await m.PlanVersion.findOne({ order: [['createdAt', 'ASC'], ['id', 'ASC']] });
  if (!first) return [];
  const payments = await m.BillingPayment.findAll({ where: { kind: 'plan', status: 'paid', fulfilledAt: { [Op.gte]: first.createdAt }, ...where }, order: [['paidAt', 'ASC'], ['id', 'ASC']] });
  if (!payments.length) return [];
  const have = new Set((await m.SubscriptionTerm.findAll({ where: { paymentId: payments.map((p) => p.id) }, attributes: ['paymentId'] })).map((t) => t.paymentId));
  return payments.filter((p) => !have.has(Number(p.id)));
};

// One purchase -> one snapshot, priced as it was when the checkout was opened. An early renewal starts where the running term of that plan ends.
const writeForPayment = async (payment) => {
  const plan = await m.Plan.findOne({ where: { slug: payment.item } });
  if (!plan) return null;
  const paidAt = payment.paidAt || payment.fulfilledAt;
  const previous = await m.SubscriptionTerm.findAll({ where: { organizationId: payment.organizationId, endsAt: { [Op.gt]: paidAt } }, order: [['id', 'DESC']] });
  let running = null;
  for (const t of previous) {
    const p = t.paymentId ? await m.BillingPayment.findByPk(t.paymentId, { attributes: ['status'] }) : null;
    if (!p || p.status !== 'refunded') { running = t; break; }
  }
  const startsAt = running && running.planId === plan.id ? running.endsAt : paidAt; // after a switch of plan the new term starts at once
  const sub = await m.BillingSubscription.findByPk(payment.organizationId);
  const endsAt = sub && Number(sub.lastPaymentId) === Number(payment.id) ? sub.paidThrough : addMonths(startsAt, payment.months);
  return writeTerm({ organizationId: payment.organizationId, planId: plan.id, paymentId: payment.id, months: payment.months, startsAt, endsAt, asOf: payment.createdAt, source: 'purchase' });
};

const captureForPayment = async (paymentId) => {
  const payment = await m.BillingPayment.findByPk(paymentId);
  if (!payment || payment.kind !== 'plan' || !payment.fulfilledAt) return null;
  if (await m.SubscriptionTerm.findOne({ where: { paymentId: payment.id } })) return null;
  // an earlier purchase that was missed is written first, so the newest purchase stays the newest row
  for (const earlier of await uncaptured({ organizationId: payment.organizationId, paidAt: { [Op.lte]: payment.paidAt || payment.fulfilledAt }, id: { [Op.ne]: payment.id } })) await writeForPayment(earlier);
  return writeForPayment(payment);
};

// Subscriptions already running when this was installed get a snapshot of TODAY's terms (what they originally saw was never recorded), and any
// purchase since then that was missed (a crash between delivery and capture) is picked up.
const captureTerms = async (now = new Date()) => {
  let made = 0;
  if (!(await m.PlanVersion.count())) return 0;
  for (const p of await uncaptured()) if (await writeForPayment(p)) made += 1;
  const subs = await m.BillingSubscription.findAll({ where: { status: 'active', paidThrough: { [Op.gt]: now } } });
  for (const sub of subs) {
    if (await resolver.termAt(sub.organizationId, now)) continue;
    if (await writeTerm({ organizationId: sub.organizationId, planId: sub.planId, paymentId: sub.lastPaymentId || null, months: null, startsAt: wholeSecond(now), endsAt: sub.paidThrough, asOf: now, source: 'backfill' })) made += 1;
  }
  return made;
};

const run = async () => ({ versions: await mirror(), terms: await captureTerms() });
const start = () => {
  const tick = () => run().catch((err) => console.error('[pricing-sync]', err.message));
  tick();
  setInterval(tick, 5 * 60 * 1000).unref();
};

module.exports = { mirror, differences, captureForPayment, captureTerms, run, start };
