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
// Deliberately fails open in two cases: no plan assigned (every org today)
// and an unrecognized feature key (so a typo or a not-yet-registered
// feature never accidentally locks everyone out).
const organizationHasFeature = async (organizationId, featureKey) => {
  const org = await Organization.findByPk(organizationId);
  if (!org || !org.planId) return true;

  const feature = await Feature.findOne({ where: { key: featureKey } });
  if (!feature) return true;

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
