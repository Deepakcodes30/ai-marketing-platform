const { User, OrganizationMember } = require('../models');
const AppError = require('../errors/AppError');
const { hashPassword, comparePassword } = require('../utils/password.util');
const tokenService = require('./token.service');

const getProfile = async (userId) => {
  const user = await User.findByPk(userId);
  if (!user) throw new AppError('User not found.', 404, 'NOT_FOUND');
  return user;
};

const updateProfile = async (userId, { name }) => {
  const user = await User.findByPk(userId);
  if (!user) throw new AppError('User not found.', 404, 'NOT_FOUND');

  if (name) user.name = name;
  await user.save();

  return user;
};

const changePassword = async (userId, { currentPassword, newPassword }) => {
  const user = await User.scope('withSecrets').findByPk(userId);
  if (!user || !user.passwordHash) {
    throw new AppError(
      'Password change is not available for this account.',
      400,
      'NOT_SUPPORTED'
    );
  }

  const isMatch = await comparePassword(currentPassword, user.passwordHash);
  if (!isMatch) {
    throw new AppError('Current password is incorrect.', 401, 'INVALID_CREDENTIALS');
  }

  user.passwordHash = await hashPassword(newPassword);
  await user.save();

  // Force other sessions to re-authenticate after a password change.
  await tokenService.revokeAllUserTokens(user.id);
};

const setActiveOrganization = async (userId, organizationId) => {
  const membership = await OrganizationMember.findOne({ where: { userId, organizationId } });
  if (!membership) {
    throw new AppError('You do not have access to this workspace.', 403, 'FORBIDDEN');
  }

  const user = await User.findByPk(userId);
  user.lastActiveOrganizationId = organizationId;
  await user.save();

  return user;
};

module.exports = { getProfile, updateProfile, changePassword, setActiveOrganization };
