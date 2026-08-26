const { Organization, OrganizationMember, sequelize } = require('../models');
const AppError = require('../errors/AppError');
const normalizeWebsite = require('../utils/normalizeWebsite.util');
const { assertMembership } = require('./organizationAccess.service');

const createOrganization = async (userId, data) => {
  const payload = { ...data, website: normalizeWebsite(data.website) };

  return sequelize.transaction(async (transaction) => {
    const organization = await Organization.create(payload, { transaction });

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

  await organization.update(payload);
  return { ...organization.toJSON(), role: membership.role };
};

module.exports = {
  createOrganization,
  listUserOrganizations,
  getOrganizationForUser,
  updateOrganization,
};
