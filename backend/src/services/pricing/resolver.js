// The one answer to "what applies at this moment?". Reads only the versioned tables and purchase snapshots. Nothing charges from it yet (Phase 2).
const { Op } = require('sequelize');
const m = require('../../models');

const latest = (Model, where, at) => Model.findOne({ where: { ...where, effectiveFrom: { [Op.lte]: at } }, order: [['effectiveFrom', 'DESC'], ['id', 'DESC']] });

// The paid term that protects this business at `at` (meant for "now"). Protection follows the subscription billing keeps: it ends when the subscription
// lapses or is refunded, and switching to a different plan gives up the old plan's term, exactly as the credits are given up.
const termAt = async (organizationId, at = new Date()) => {
  const sub = await m.BillingSubscription.findByPk(Number(organizationId));
  if (!sub || sub.status !== 'active' || sub.paidThrough <= at) return null;
  const terms = await m.SubscriptionTerm.findAll({ where: { organizationId, startsAt: { [Op.lte]: at } }, order: [['id', 'DESC']] });
  for (const term of terms) { // the newest purchase that has started decides; an early renewal has not started yet
    const payment = term.paymentId ? await m.BillingPayment.findByPk(term.paymentId, { attributes: ['status'] }) : null;
    if (payment && payment.status === 'refunded') continue; // a refunded purchase protects nothing
    return term.endsAt > at && term.planId === sub.planId ? term : null;
  }
  return null;
};

// During a paid term an action costs the LOWER of the cost at purchase and the current cost. If the charging unit has changed since (per carousel ->
// per picture), the two numbers cannot be compared and the term keeps what was bought. Actions added since the purchase use the current cost.
const actionPrice = async (actionKey, { organizationId = null, at = new Date() } = {}) => {
  const current = await latest(m.ActionPriceVersion, { actionKey }, at);
  if (!current) return null;
  const term = organizationId ? await termAt(organizationId, at) : null;
  const bought = term?.actionCosts?.[actionKey];
  const protectedByTerm = !!bought && (bought.unit !== current.unit || bought.credits < current.credits);
  return {
    credits: protectedByTerm ? bought.credits : current.credits, currentCredits: current.credits, unit: protectedByTerm ? bought.unit : current.unit,
    versionId: current.id, source: protectedByTerm ? 'term' : 'current', termId: protectedByTerm ? term.id : null,
  };
};

// What the business's plan gives it: the snapshot during a paid term, otherwise the current version of `planId`.
const planTerms = async (planId, { organizationId = null, at = new Date() } = {}) => {
  const term = organizationId ? await termAt(organizationId, at) : null;
  const source = term && term.planId === planId ? term : await latest(m.PlanVersion, { planId }, at);
  if (!source) return null;
  return { monthlyCredits: source.monthlyCredits, limits: source.limits, features: source.features, source: source === term ? 'term' : 'current' };
};

const planPrice = (planId, at = new Date()) => latest(m.PlanVersion, { planId }, at);
const packPrice = (packId, at = new Date()) => latest(m.PackVersion, { packId }, at);
const creditPolicies = async (at = new Date()) => (await latest(m.CreditPolicyVersion, {}, at))?.policies || null;

module.exports = { termAt, actionPrice, planTerms, planPrice, packPrice, creditPolicies };
