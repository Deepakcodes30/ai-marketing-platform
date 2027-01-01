const { OrganizationMember, Organization } = require('../models');
const AppError = require('../errors/AppError');

// Every feature scoped to a workspace (brand profile, and everything after
// it) needs this same check: is this user actually a member, and if a
// role is required, do they have it? Centralized here so each new service
// doesn't re-implement it slightly differently.
const assertMembership = async (organizationId, userId, allowedRoles = null) => {
  const membership = await OrganizationMember.findOne({ where: { organizationId, userId }, include: [{ model: Organization, as: 'organization', attributes: ['id', 'status'] }] });

  if (!membership) {
    throw new AppError('Workspace not found.', 404, 'NOT_FOUND');
  }

  const { SUSPENDED, businessError } = require('./accountStatus.service');
  if (membership.organization?.status === SUSPENDED) throw businessError(); // also stops background work that runs as the owner

  if (allowedRoles && !allowedRoles.includes(membership.role)) {
    throw new AppError('You do not have permission to do this.', 403, 'FORBIDDEN');
  }

  return membership;
};

module.exports = { assertMembership };
