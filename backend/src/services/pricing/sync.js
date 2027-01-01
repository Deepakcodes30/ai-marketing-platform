// Prices are changed in the Admin panel, which writes the tables billing reads and a version with it. Should those tables ever be changed some other way (by hand, in
// the database), the difference becomes a version too, so the history never has a gap. Fills the versions the first time. Also keeps purchase snapshots.
const { Op } = require('sequelize');
const m = require('../../models');
const audit = require('./audit');
const resolver = require('./resolver');
const publishing = require('./apply');
const kinds = require('./kinds');
const { CHARGE_UNIT } = require('./chargeUnit');

const EPOCH = new Date('2000-01-01T00:00:00Z'); // the first version applies to any earlier moment
const { MONTHS } = require('./terms');
// Compared with object keys sorted: MySQL stores JSON objects in its own key order, which must not look like a change.
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' && !(v instanceof Date) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const same = (a, b) => JSON.stringify(sorted(a ?? null)) === JSON.stringify(sorted(b ?? null));
const wholeSecond = (d) => new Date(Math.floor(d.getTime() / 1000) * 1000); // the columns hold whole seconds; MySQL would round up otherwise

// What a plan (loaded with its features) says now, in the shape a version keeps it.
const planValues = (p) => ({ planSlug: p.slug || `plan-${p.id}`, pricePaise: p.pricePaise ?? null, monthlyCredits: p.monthlyCredits ?? null, trialDays: p.trialDays ?? null, limits: p.limits ?? null, features: (p.features || []).map((f) => f.key).sort(), termOptions: p.termOptions ?? null, isActive: !!p.isActive });
const actionValues = (a) => ({ credits: a.credits, unit: CHARGE_UNIT, label: a.label, isActive: !!a.isActive });
const packValues = (p) => ({ slug: p.slug, credits: p.credits, pricePaise: p.pricePaise ?? null, isActive: !!p.isActive });
const loadPlan = (planId, transaction) => m.Plan.findByPk(planId, { include: [{ model: m.Feature, as: 'features' }], transaction });

const currentRows = async () => {
  const [actions, plans, packs] = await Promise.all([
    m.CreditAction.findAll(), m.Plan.findAll({ include: [{ model: m.Feature, as: 'features' }] }), m.CreditPack.findAll(),
  ]);
  const rules = await resolver.creditPolicies();
  return {
    actions: actions.map((a) => ({ key: { actionKey: a.actionKey }, values: actionValues(a) })),
    plans: plans.map((p) => ({ key: { planId: p.id }, values: planValues(p) })),
    packs: packs.map((p) => ({ key: { packId: p.id }, values: packValues(p) })),
    // The rules live only in their versions. What is missing there (everything, on a new installation) is filled in once with the starting values.
    policies: [{ key: {}, values: { policies: { monthlyExpiry: 'first_of_month_utc', termMonths: MONTHS, ...resolver.defaultRules(), ...rules } } }],
  };
};
const MODELS = () => ({ actions: m.ActionPriceVersion, plans: m.PlanVersion, packs: m.PackVersion, policies: m.CreditPolicyVersion });

// The same three things under the names used here and in kinds.js.
const SINGULAR = { actions: 'action', packs: 'pack', policies: 'policy' };

// The latest version in force at `at`, as the difference from `values`. null when nothing differs, or when the version in force is a published change that has
// not been written to the live tables yet (that is not a change somebody made to them).
const difference = async (kind, Model, key, values, at, transaction) => {
  const cancelled = kind === 'plans' ? await resolver.cancelledPlanVersions(transaction) : await kinds.cancelledIds(SINGULAR[kind], transaction);
  const last = await Model.findOne({ where: { ...key, ...(cancelled.length ? { id: { [Op.notIn]: cancelled } } : {}), effectiveFrom: { [Op.lte]: at } }, order: [['effectiveFrom', 'DESC'], ['id', 'DESC']], transaction });
  const previous = last && Object.fromEntries(Object.keys(values).map((f) => [f, last[f]]));
  if (last && !Object.keys(values).some((f) => !same(previous[f], values[f]))) return null;
  if (last && last.source === 'admin') {
    const applied = kind === 'plans'
      ? await m.PlanVersionEvent.findOne({ where: { versionId: last.id, event: 'applied' }, transaction })
      : await m.PriceVersionEvent.findOne({ where: { kind: SINGULAR[kind], versionId: last.id, event: 'applied' }, transaction });
    if (!applied) return null;
  }
  return { kind, key, previous, next: values };
};

// -> [{ kind, key, previous, next }] : what differs between the live tables and the latest versions
const differences = async (at = new Date()) => {
  const rows = await currentRows();
  const out = [];
  for (const [kind, Model] of Object.entries(MODELS())) {
    for (const { key, values } of rows[kind]) {
      const found = await difference(kind, Model, key, values, at);
      if (found) out.push(found);
    }
  }
  return out;
};

const mirror = async (now = new Date()) => {
  await publishing.applyDue(now);
  const at = wholeSecond(now);
  const changed = await differences(at);
  const firstTime = new Set();
  for (const [kind, Model] of Object.entries(MODELS())) if (!(await Model.count())) firstTime.add(kind);
  let recorded = 0;
  for (let c of changed) {
    await m.sequelize.transaction(async (transaction) => {
      // It may have been published while we were looking: take the live row's lock and look again.
      if (c.kind === 'plans') {
        await m.Plan.findByPk(c.key.planId, { transaction, lock: transaction.LOCK.UPDATE });
        const plan = await loadPlan(c.key.planId, transaction);
        c = plan && await difference('plans', m.PlanVersion, c.key, planValues(plan), at, transaction);
        if (!c) return;
      } else if (c.kind === 'actions' || c.kind === 'packs') {
        const Live = c.kind === 'actions' ? m.CreditAction : m.CreditPack;
        const row = await Live.findByPk(Object.values(c.key)[0], { transaction, lock: transaction.LOCK.UPDATE });
        c = row && await difference(c.kind, MODELS()[c.kind], c.key, c.kind === 'actions' ? actionValues(row) : packValues(row), at, transaction);
        if (!c) return;
      }
      await MODELS()[c.kind].create({ ...c.key, ...c.next, effectiveFrom: firstTime.has(c.kind) ? EPOCH : at, source: firstTime.has(c.kind) ? 'backfill' : 'mirror', createdBy: null }, { transaction });
      await audit.record({ actorLabel: 'system:mirror', action: firstTime.has(c.kind) ? 'pricing.backfilled' : 'pricing.version_added', entityType: c.kind, entityId: Object.values(c.key)[0] ?? 'policies', previous: c.previous, next: c.next }, { transaction });
      recorded += 1;
    });
  }
  return recorded;
};

// What each action cost at an earlier moment, from the recorded versions. An action that was switched off cost nothing.
const actionCostsAt = async (at) => {
  const rows = await m.ActionPriceVersion.findAll({ where: { effectiveFrom: { [Op.lte]: at }, ...await kinds.live('action') }, order: [['effectiveFrom', 'ASC'], ['id', 'ASC']] });
  return Object.fromEntries(rows.map((r) => [r.actionKey, { credits: r.isActive === false ? 0 : r.credits, unit: r.unit }])); // the last one wins
};
// What each action is charged right now: the same rows the charge itself reads.
const actionCostsNow = async () => Object.fromEntries((await m.CreditAction.findAll()).map((a) => [a.actionKey, { credits: a.isActive ? a.credits : 0, unit: CHARGE_UNIT }]));

// The plan as a checkout shows it, kept on the payment so the term is exactly what was offered, whatever happens to the plan before the money arrives.
const checkoutSnapshot = async (plan, { discountPercent = 0, at = new Date() } = {}) => {
  const { pricePaise, monthlyCredits, limits, features } = planValues(plan);
  const version = await resolver.planPrice(plan.id, at);
  return { planId: plan.id, planVersionId: version?.id ?? null, pricePaise, monthlyCredits, limits, features, discountPercent, actionCosts: await actionCostsNow() };
};
// The terms of a purchase: what its checkout showed, or (a checkout from before that was kept) the versions in force when it was opened.
const termsOfPurchase = async (payment, planId) => {
  const kept = payment.planTerms;
  if (kept && kept.planId === planId) return kept;
  const version = await resolver.planPrice(planId, payment.createdAt);
  return version && { planVersionId: version.id, pricePaise: version.pricePaise, monthlyCredits: version.monthlyCredits, limits: version.limits, features: version.features, actionCosts: await actionCostsAt(payment.createdAt) };
};

const writeTerm = async ({ organizationId, planId, paymentId, months, startsAt, endsAt, source, terms }, { transaction } = {}) => {
  if (!terms) return null;
  // the version is a reference, the values below are what protects the customer: a version that is no longer there must not stop them being written down
  const version = terms.planVersionId ? await m.PlanVersion.findByPk(terms.planVersionId, { attributes: ['id'], transaction }) : null;
  try {
    return await m.SubscriptionTerm.create({
      organizationId, planId, planVersionId: version ? version.id : null, paymentId, months, startsAt, endsAt, source,
      monthlyCredits: terms.monthlyCredits, pricePaise: terms.pricePaise, limits: terms.limits, features: terms.features, actionCosts: terms.actionCosts,
    }, { transaction });
  } catch (err) {
    if (err.name === 'SequelizeUniqueConstraintError') return null; // already captured
    throw err;
  }
};

// Called while billing delivers a plan purchase, inside its transaction, so the term exists before the first credit is granted under it.
const writeAtDelivery = async (payment, { planId, startsAt, endsAt }, transaction) => writeTerm({
  organizationId: payment.organizationId, planId, paymentId: payment.id, months: payment.months, startsAt: wholeSecond(startsAt), endsAt, source: 'purchase', terms: await termsOfPurchase(payment, planId),
}, { transaction });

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
  return writeTerm({ organizationId: payment.organizationId, planId: plan.id, paymentId: payment.id, months: payment.months, startsAt, endsAt, source: 'purchase', terms: await termsOfPurchase(payment, plan.id) });
};

// Earlier purchases of this business that have no snapshot, written before a newer one so that the newest purchase stays the newest row.
const captureEarlier = async (payment) => {
  for (const earlier of await uncaptured({ organizationId: payment.organizationId, id: { [Op.ne]: payment.id } })) await writeForPayment(earlier);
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
    const plan = await loadPlan(sub.planId);
    if (!plan) continue;
    // today's terms are the live plan's; they cover up to where an already recorded renewal starts
    const renewal = await m.SubscriptionTerm.findOne({ where: { organizationId: sub.organizationId, planId: sub.planId, startsAt: { [Op.gt]: now } }, order: [['startsAt', 'ASC']] });
    const paymentId = sub.lastPaymentId && !(await m.SubscriptionTerm.findOne({ where: { paymentId: sub.lastPaymentId } })) ? sub.lastPaymentId : null;
    const terms = await checkoutSnapshot(plan, { at: now });
    if (await writeTerm({ organizationId: sub.organizationId, planId: sub.planId, paymentId, months: null, startsAt: wholeSecond(now), endsAt: renewal ? renewal.startsAt : sub.paidThrough, source: 'backfill', terms })) made += 1;
  }
  return made;
};

const run = async () => ({ versions: await mirror(), terms: await captureTerms() });
const start = () => {
  const tick = (job) => () => job().catch((err) => console.error('[pricing-sync]', err.message));
  tick(run)();
  setInterval(tick(run), 5 * 60 * 1000).unref();
  setInterval(tick(publishing.applyDue), 30 * 1000).unref(); // scheduled plan changes
};

module.exports = { mirror, differences, planValues, loadPlan, checkoutSnapshot, writeAtDelivery, captureEarlier, captureForPayment, captureTerms, run, start };
