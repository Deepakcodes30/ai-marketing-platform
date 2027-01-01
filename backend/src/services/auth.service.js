const { User } = require('../models');
const AppError = require('../errors/AppError');
const { hashPassword, comparePassword } = require('../utils/password.util');
const { generateRawToken, hashToken } = require('../utils/generateToken.util');
const tokenService = require('./token.service');
const emailService = require('./email.service');
const { SUSPENDED, personError } = require('./accountStatus.service');
const env = require('../config/env');

// Email verification is mandatory: an account that has not proven it controls its address cannot sign in, refresh a session or call the API. The same
// answer is used everywhere so the frontend can offer "resend the verification email".
const unverifiedError = () => new AppError(
  'Please verify your email address before logging in. Check your inbox for the verification link, or request a new one.',
  403,
  'EMAIL_NOT_VERIFIED'
);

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

  try {
    await emailService.sendVerificationEmail(user, rawVerifyToken);
  } catch (err) {
    // The account exists; only the email failed. Say so, so the person can ask for a new one instead of waiting for a message that is not coming.
    throw new AppError('Your account was created, but we could not send the verification email. Please use "resend verification email" in a minute.', 502, 'EMAIL_SEND_FAILED');
  }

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

  // Checked AFTER the password, so this answer is only ever given to someone who knows it: a stranger cannot use it to learn which emails are
  // registered or unverified. Nothing is issued and no login is recorded.
  if (!user.isEmailVerified) throw unverifiedError();
  if (user.status === SUSPENDED) throw personError();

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

  if (!user.isEmailVerified) {
    await tokenService.revokeAllUserTokens(user.id); // an unverified account keeps no session at all
    throw unverifiedError();
  }
  if (user.status === SUSPENDED) {
    await tokenService.revokeAllUserTokens(user.id);
    throw personError();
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

  // A delivery failure must not change the answer: this endpoint only does something for accounts that exist, so a visible error would reveal which
  // emails are registered. The failure is already logged (without the message) by the email service.
  await emailService.sendVerificationEmail(user, rawVerifyToken).catch(() => {});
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

  await emailService.sendPasswordResetEmail(user, rawResetToken).catch(() => {}); // same reason as above: never reveal which emails exist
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
  // The reset link went to the mailbox and was used from it, which proves the person controls the address. Without this, someone who lost their
  // verification email could reset their password and still be locked out.
  if (!user.isEmailVerified) {
    user.isEmailVerified = true;
    user.emailVerificationTokenHash = null;
    user.emailVerificationExpiresAt = null;
  }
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
