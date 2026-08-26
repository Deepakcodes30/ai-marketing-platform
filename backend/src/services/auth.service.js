const { User } = require('../models');
const AppError = require('../errors/AppError');
const { hashPassword, comparePassword } = require('../utils/password.util');
const { generateRawToken, hashToken } = require('../utils/generateToken.util');
const tokenService = require('./token.service');
const emailService = require('./email.service');
const env = require('../config/env');

const signup = async ({ name, email, password }) => {
  const existing = await User.findOne({ where: { email } });
  if (existing) {
    throw new AppError('An account with this email already exists.', 409, 'EMAIL_IN_USE');
  }

  const passwordHash = await hashPassword(password);
  const rawVerifyToken = generateRawToken();

  const user = await User.scope('withSecrets').create({
    name,
    email,
    passwordHash,
    authProvider: 'local',
    isEmailVerified: false,
    emailVerificationTokenHash: hashToken(rawVerifyToken),
    emailVerificationExpiresAt: new Date(
      Date.now() + env.tokens.emailVerificationExpiryHours * 60 * 60 * 1000
    ),
  });

  await emailService.sendVerificationEmail(user, rawVerifyToken);

  return User.findByPk(user.id); // default scope strips secrets before returning
};

const login = async ({ email, password }, meta) => {
  const user = await User.scope('withSecrets').findOne({ where: { email } });
  if (!user || !user.passwordHash) {
    throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
  }

  const isMatch = await comparePassword(password, user.passwordHash);
  if (!isMatch) {
    throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
  }

  user.lastLoginAt = new Date();
  await user.save();

  const tokens = await tokenService.issueTokenPair(user, meta);
  const safeUser = await User.findByPk(user.id);

  return { user: safeUser, ...tokens };
};

const logout = async (rawRefreshToken) => {
  if (rawRefreshToken) {
    await tokenService.revokeRefreshToken(rawRefreshToken);
  }
};

const refreshSession = async (rawRefreshToken, meta) => {
  if (!rawRefreshToken) {
    throw new AppError('No refresh token provided.', 401, 'UNAUTHORIZED');
  }

  let userId;
  try {
    userId = await tokenService.rotateRefreshToken(rawRefreshToken);
  } catch (err) {
    throw new AppError('Session expired. Please log in again.', 401, 'INVALID_REFRESH_TOKEN');
  }

  const user = await User.findByPk(userId);
  if (!user) {
    throw new AppError('User no longer exists.', 401, 'UNAUTHORIZED');
  }

  const tokens = await tokenService.issueTokenPair(user, meta);
  return { user, ...tokens };
};

const verifyEmail = async (rawToken) => {
  const tokenHash = hashToken(rawToken);
  const user = await User.scope('withSecrets').findOne({
    where: { emailVerificationTokenHash: tokenHash },
  });

  if (!user || !user.emailVerificationExpiresAt || user.emailVerificationExpiresAt < new Date()) {
    throw new AppError('Verification link is invalid or has expired.', 400, 'INVALID_TOKEN');
  }

  user.isEmailVerified = true;
  user.emailVerificationTokenHash = null;
  user.emailVerificationExpiresAt = null;
  await user.save();

  return true;
};

const resendVerificationEmail = async (email) => {
  const user = await User.scope('withSecrets').findOne({ where: { email } });
  if (!user || user.isEmailVerified) {
    return; // silent no-op — never reveal account existence/verification state
  }

  const rawVerifyToken = generateRawToken();
  user.emailVerificationTokenHash = hashToken(rawVerifyToken);
  user.emailVerificationExpiresAt = new Date(
    Date.now() + env.tokens.emailVerificationExpiryHours * 60 * 60 * 1000
  );
  await user.save();

  await emailService.sendVerificationEmail(user, rawVerifyToken);
};

const forgotPassword = async (email) => {
  const user = await User.scope('withSecrets').findOne({ where: { email } });
  if (!user) {
    return; // silent no-op — never reveal whether an email is registered
  }

  const rawResetToken = generateRawToken();
  user.passwordResetTokenHash = hashToken(rawResetToken);
  user.passwordResetExpiresAt = new Date(
    Date.now() + env.tokens.resetPasswordExpiryMin * 60 * 1000
  );
  await user.save();

  await emailService.sendPasswordResetEmail(user, rawResetToken);
};

const resetPassword = async (rawToken, newPassword) => {
  const tokenHash = hashToken(rawToken);
  const user = await User.scope('withSecrets').findOne({
    where: { passwordResetTokenHash: tokenHash },
  });

  if (!user || !user.passwordResetExpiresAt || user.passwordResetExpiresAt < new Date()) {
    throw new AppError('Reset link is invalid or has expired.', 400, 'INVALID_TOKEN');
  }

  user.passwordHash = await hashPassword(newPassword);
  user.passwordResetTokenHash = null;
  user.passwordResetExpiresAt = null;
  await user.save();

  // Security best practice: force every existing session to log in again.
  await tokenService.revokeAllUserTokens(user.id);
};

module.exports = {
  signup,
  login,
  logout,
  refreshSession,
  verifyEmail,
  resendVerificationEmail,
  forgotPassword,
  resetPassword,
};
