// The one answer to "what applies at this moment?": the versioned tables and purchase snapshots, and how a paid term protects what was bought.
const { Op } = require('sequelize');
const m = require('../../models');
const env = require('../../config/env');
const kinds = require('./kinds');
const creditPrices = require('../../config/creditPrices.json');

const latest = (Model, where, at) => Model.findOne({ where: { ...where, effectiveFrom: { [Op.lte]: at } }, order: [['effectiveFrom', 'DESC'], ['id', 'DESC']] });

// The paid term that protects this business at `at` (meant for "now"). Protection follows the subscription billing keeps: it ends when the subscription
// lapses or is refunded, and switching to a different plan gives up the old plan's term, exactly as the credits are given up.
const termAt = async (organizationId, at = new Date(), transaction = undefined) => {
  const sub = await m.BillingSubscription.findByPk(Number(organizationId), { transaction });
  if (!sub || sub.status !== 'active' || sub.paidThrough <= at) return null;
  const terms = await m.SubscriptionTerm.findAll({ where: { organizationId, startsAt: { [Op.lte]: at } }, order: [['id', 'DESC']], transaction });
  for (const term of terms) { // the newest purchase that has started decides; an early renewal has not started yet
    const payment = term.paymentId ? await m.BillingPayment.findByPk(term.paymentId, { attributes: ['status'], transaction }) : null;
    if (payment && payment.status === 'refunded') continue; // a refunded purchase protects nothing
    // Terms recorded late for a running subscription stop where an already recorded renewal starts: from then on the renewal (an older row) decides.
    if (term.source === 'backfill' && term.endsAt <= at) continue;
    return term.endsAt > at && term.planId === sub.planId ? term : null;
  }
  return null;
};

// During a paid term an action costs the LOWER of the cost at purchase and the current cost. If the charging unit has changed since (per carousel ->
// per picture), the two numbers cannot be compared and the term keeps what was bought. Actions added since the purchase use the current cost.
// `current` is { credits, unit } (credits 0 = free today); `bought` is the snapshot's entry, or undefined.
const protectedCost = (current, bought) => {
  const kept = !!bought && (bought.unit !== current.unit || bought.credits < current.credits);
  return { credits: kept ? bought.credits : current.credits, unit: kept ? bought.unit : current.unit, fromTerm: kept };
};

const actionPrice = async (actionKey, { organizationId = null, at = new Date() } = {}) => {
  const current = await latest(m.ActionPriceVersion, { actionKey, ...await kinds.live('action') }, at);
  if (!current) return null;
  const term = organizationId ? await termAt(organizationId, at) : null;
  const currentCredits = current.isActive === false ? 0 : current.credits;
  const cost = protectedCost({ credits: currentCredits, unit: current.unit }, term?.actionCosts?.[actionKey]);
  return { credits: cost.credits, currentCredits, unit: cost.unit, versionId: current.id, source: cost.fromTerm ? 'term' : 'current', termId: cost.fromTerm ? term.id : null };
};

// What the business's plan gives it: the snapshot during a paid term, otherwise the current version of `planId`.
const planTerms = async (planId, { organizationId = null, at = new Date() } = {}) => {
  const term = organizationId ? await termAt(organizationId, at) : null;
  const source = term && term.planId === planId ? term : await planPrice(planId, at);
  if (!source) return null;
  return { monthlyCredits: source.monthlyCredits, limits: source.limits, features: source.features, source: source === term ? 'term' : 'current' };
};

// The term whose credits, limits and features still apply to this business on `planId`, or null when the live plan applies.
const paidTerm = async (organizationId, planId, { at = new Date(), transaction } = {}) => {
  if (!env.pricing.termProtection) return null;
  const term = await termAt(organizationId, at, transaction);
  return term && term.planId === planId ? term : null;
};

// A scheduled change that was cancelled never applied.
const cancelledPlanVersions = async (transaction) => (await m.PlanVersionEvent.findAll({ where: { event: 'cancelled' }, attributes: ['versionId'], transaction })).map((e) => e.versionId);
const planPrice = async (planId, at = new Date()) => {
  const cancelled = await cancelledPlanVersions();
  return latest(m.PlanVersion, { planId, ...(cancelled.length ? { id: { [Op.notIn]: cancelled } } : {}) }, at);
};
const packPrice = async (packId, at = new Date()) => latest(m.PackVersion, { packId, ...await kinds.live('pack') }, at);
const creditPolicies = async (at = new Date()) => (await latest(m.CreditPolicyVersion, await kinds.live('policy'), at))?.policies || null;

// The credit rules in force at `at`, with the built-in value for any rule that has never been published.
const defaultRules = () => ({ topupValidDays: env.payments.topupValidDays, refundValidDays: 7, slideRegenerations: creditPrices.limits.carouselSlideRegenerations });
const rulesAt = async (at = new Date()) => ({ ...defaultRules(), ...await creditPolicies(at) });
// The rules for one business: a paid term never has fewer free remakes, or a shorter life for returned credits, than when it was bought.
const rulesFor = async (organizationId, at = new Date()) => {
  const now = await rulesAt(at);
  const term = env.pricing.termProtection && organizationId ? await termAt(organizationId, at) : null;
  if (!term) return now;
  const payment = term.paymentId ? await m.BillingPayment.findByPk(term.paymentId, { attributes: ['createdAt'] }) : null;
  const bought = await rulesAt(payment?.createdAt || term.createdAt);
  return { ...now, refundValidDays: Math.max(now.refundValidDays, bought.refundValidDays), slideRegenerations: Math.max(now.slideRegenerations, bought.slideRegenerations) };
};

module.exports = { termAt, paidTerm, protectedCost, actionPrice, planTerms, planPrice, cancelledPlanVersions, packPrice, creditPolicies, defaultRules, rulesAt, rulesFor };
