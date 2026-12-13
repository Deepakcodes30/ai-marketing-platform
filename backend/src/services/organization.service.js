const entitlements = require('./entitlements.service');
const { Organization, OrganizationMember, Plan, sequelize } = require('../models');
const env = require('../config/env');
const AppError = require('../errors/AppError');
const normalizeWebsite = require('../utils/normalizeWebsite.util');
const { assertMembership } = require('./organizationAccess.service');
const businessWebsite = require('./businessWebsite.service');

const createOrganization = async (userId, data) => {
  const payload = { ...data, website: normalizeWebsite(data.website) };

  return sequelize.transaction(async (transaction) => {
    await entitlements.assertCanCreateWorkspace(userId, transaction); // how many businesses one person may own, under their plan
    // A business with no plan is denied every plan-gated feature (access fails closed), so a new one starts on the configured default plan (DEFAULT_PLAN_NAME).
    // Not set, or no active plan of that name: unchanged behaviour (no plan).
    const plan = env.defaultPlanName ? await Plan.findOne({ where: { name: env.defaultPlanName, isActive: true }, transaction }) : null;
    const organization = await Organization.create(plan ? { ...payload, planId: plan.id } : payload, { transaction });

    await OrganizationMember.create(
      { organizationId: organization.id, userId, role: 'owner' },
      { transaction }
    );

    return { ...organization.toJSON(), role: 'owner' };
  });
};

const listUserOrganizations = async (userId) => {
  const memberships = await OrganizationMember.findAll({
    where: { userId },
    include: [{ model: Organization, as: 'organization' }],
    order: [['createdAt', 'ASC']],
  });

  return memberships.map((membership) => ({
    ...membership.organization.toJSON(),
    role: membership.role,
  }));
};

const getOrganizationForUser = async (organizationId, userId) => {
  const membership = await assertMembership(organizationId, userId);

  const organization = await Organization.findByPk(organizationId);
  if (!organization) {
    throw new AppError('Workspace not found.', 404, 'NOT_FOUND');
  }

  return { ...organization.toJSON(), role: membership.role };
};

const updateOrganization = async (organizationId, userId, data) => {
  const membership = await assertMembership(organizationId, userId, ['owner', 'admin']);

  const organization = await Organization.findByPk(organizationId);
  if (!organization) {
    throw new AppError('Workspace not found.', 404, 'NOT_FOUND');
  }

  const payload = { ...data };
  if ('website' in payload) payload.website = normalizeWebsite(payload.website);
  if ('timezone' in payload && !payload.timezone) payload.timezone = null; // cleared

  await organization.update(payload);
  if ('website' in payload) await businessWebsite.shareFrom(organizationId, organization.website, { from: 'organization' });
  return { ...organization.toJSON(), role: membership.role };
};

module.exports = {
  createOrganization,
  listUserOrganizations,
  getOrganizationForUser,
  updateOrganization,
};
