const { Plan, Feature, PlanFeature, Organization } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const AppError = require('../errors/AppError');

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

const createPlan = async (data) => {
  return Plan.create({
    name: data.name,
    description: data.description || null,
    priceMonthly: data.priceMonthly ?? null,
    isActive: data.isActive ?? true,
  });
};

const updatePlan = async (planId, data) => {
  const plan = await Plan.findByPk(planId);
  if (!plan) throw new AppError('Plan not found.', 404, 'NOT_FOUND');
  await plan.update(data);
  return getPlan(planId);
};

const deletePlan = async (planId) => {
  const plan = await Plan.findByPk(planId);
  if (!plan) throw new AppError('Plan not found.', 404, 'NOT_FOUND');
  await plan.destroy();
};

// The actual configuration action for "add a feature to a plan later" -
// a plain data operation, no code change or deploy needed.
const addFeatureToPlan = async (planId, featureKey) => {
  const plan = await Plan.findByPk(planId);
  if (!plan) throw new AppError('Plan not found.', 404, 'NOT_FOUND');
  const feature = await Feature.findOne({ where: { key: featureKey } });
  if (!feature) throw new AppError(`Unknown feature key: ${featureKey}`, 404, 'NOT_FOUND');

  const [, created] = await PlanFeature.findOrCreate({ where: { planId, featureId: feature.id } });
  if (!created) throw new AppError('This plan already includes that feature.', 400, 'VALIDATION_ERROR');
  return getPlan(planId);
};

const removeFeatureFromPlan = async (planId, featureKey) => {
  const feature = await Feature.findOne({ where: { key: featureKey } });
  if (!feature) throw new AppError(`Unknown feature key: ${featureKey}`, 404, 'NOT_FOUND');
  await PlanFeature.destroy({ where: { planId, featureId: feature.id } });
  return getPlan(planId);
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
  if (!org || !org.planId) return false;

  const feature = await Feature.findOne({ where: { key: featureKey } });
  if (!feature) return false;

  const link = await PlanFeature.findOne({ where: { planId: org.planId, featureId: feature.id } });
  return !!link;
};

module.exports = {
  listFeatures,
  listPlans,
  getPlan,
  createPlan,
  updatePlan,
  deletePlan,
  addFeatureToPlan,
  removeFeatureFromPlan,
  setOrganizationPlan,
  organizationHasFeature,
};
