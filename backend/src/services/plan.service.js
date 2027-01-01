const { Plan, Feature, PlanFeature, Organization } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const AppError = require('../errors/AppError');
const resolver = require('./pricing/resolver');

// The feature registry is data, not code - always readable, never
// created/edited via API, since each row represents a real capability
// that actually exists in the codebase, not something dynamically defined.
const listFeatures = async () => {
  return Feature.findAll({ order: [['category', 'ASC'], ['name', 'ASC']] });
};

const listPlans = async () => {
  return Plan.findAll({
    include: [{ model: Feature, as: 'features', through: { attributes: [] } }],
    order: [['id', 'ASC']],
  });
};

const getPlan = async (planId) => {
  const plan = await Plan.findByPk(planId, {
    include: [{ model: Feature, as: 'features', through: { attributes: [] } }],
  });
  if (!plan) throw new AppError('Plan not found.', 404, 'NOT_FOUND');
  return plan;
};

// Requires org ownership since changing billing tier is a sensitive,
// owner-level action, not something any editor should be able to do.
const setOrganizationPlan = async (organizationId, userId, planId) => {
  await assertMembership(organizationId, userId, ['owner']);
  // Once credits are measured or enforced for a business, its plan decides what it gets for what it pays, so an owner cannot pick a bigger one for free.
  // (Plans are then changed by billing, or by an admin: scripts/billing-admin.js comp.)
  if ((await require('./credit.service').getMode(organizationId)) !== 'off') {
    throw new AppError('Your plan is managed through billing. Contact support to change it.', 403, 'PLAN_MANAGED_BY_BILLING');
  }
  if (planId !== null) {
    const plan = await Plan.findByPk(planId);
    if (!plan) throw new AppError('Plan not found.', 404, 'NOT_FOUND');
  }
  const org = await Organization.findByPk(organizationId);
  if (!org) throw new AppError('Workspace not found.', 404, 'NOT_FOUND');
  await org.update({ planId });
  return Organization.findByPk(organizationId, { include: [{ model: Plan, as: 'plan' }] });
};

// The actual access-control check, used by the requireFeature middleware.
// Fails CLOSED by design: no plan, or an unrecognized feature key
// (including a typo), both deny access. A real billing system must
// treat "we don't know" as "no access" - the opposite default silently
// grants unlimited access to anything not yet wired up correctly. This
// requires every real organization to have an actual plan with the
// right features assigned - see the paired migration that backfills
// this for existing organizations before this logic takes effect.
const organizationHasFeature = async (organizationId, featureKey) => {
  const org = await Organization.findByPk(organizationId);
  if (!org) return false;

  const feature = await Feature.findOne({ where: { key: featureKey } });
  if (!feature) return false;
  const includes = async (planId) => !!planId && !!(await PlanFeature.findOne({ where: { planId, featureId: feature.id } }));

  if (await includes(org.planId)) return true;
  // a plan given free of charge comes with its features, added to whatever the business already has
  if (await includes(await require('./credit.service').freePlanId(org.id))) return true;
  if (!org.planId) return false;

  // Nothing that was bought is taken away during a paid term, even if the plan no longer has it.
  const term = await resolver.paidTerm(org.id, org.planId);
  return !!term && Array.isArray(term.features) && term.features.includes(featureKey);
};

module.exports = {
  listFeatures,
  listPlans,
  getPlan,
  setOrganizationPlan,
  organizationHasFeature,
};
