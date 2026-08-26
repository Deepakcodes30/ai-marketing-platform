const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const authService = require('../services/auth.service');
const env = require('../config/env');

const REFRESH_COOKIE = 'refreshToken';

const cookieOptions = {
  httpOnly: true,
  secure: env.nodeEnv === 'production',
  sameSite: 'lax',
  path: '/api/v1/auth',
};

const signup = catchAsync(async (req, res) => {
  const user = await authService.signup(req.body);
  return success(res, { user }, null, 201);
});

const login = catchAsync(async (req, res) => {
  const meta = { userAgent: req.headers['user-agent'], ipAddress: req.ip };
  const { user, accessToken, refreshToken } = await authService.login(req.body, meta);

  res.cookie(REFRESH_COOKIE, refreshToken, cookieOptions);
  return success(res, { user, accessToken });
});

const logout = catchAsync(async (req, res) => {
  const refreshToken = req.cookies?.[REFRESH_COOKIE];
  await authService.logout(refreshToken);
  res.clearCookie(REFRESH_COOKIE, cookieOptions);
  return success(res, { message: 'Logged out successfully.' });
});

const refresh = catchAsync(async (req, res) => {
  const meta = { userAgent: req.headers['user-agent'], ipAddress: req.ip };
  const refreshToken = req.cookies?.[REFRESH_COOKIE];
  const {
    user,
    accessToken,
    refreshToken: newRefreshToken,
  } = await authService.refreshSession(refreshToken, meta);

  res.cookie(REFRESH_COOKIE, newRefreshToken, cookieOptions);
  return success(res, { user, accessToken });
});

const verifyEmail = catchAsync(async (req, res) => {
  await authService.verifyEmail(req.body.token);
  return success(res, { message: 'Email verified successfully.' });
});

const resendVerification = catchAsync(async (req, res) => {
  await authService.resendVerificationEmail(req.body.email);
  return success(res, {
    message: 'If an account exists and is unverified, a new verification email has been sent.',
  });
});

const forgotPassword = catchAsync(async (req, res) => {
  await authService.forgotPassword(req.body.email);
  return success(res, {
    message: 'If an account exists with this email, a password reset link has been sent.',
  });
});

const resetPassword = catchAsync(async (req, res) => {
  await authService.resetPassword(req.body.token, req.body.newPassword);
  return success(res, { message: 'Password has been reset. Please log in again.' });
});

module.exports = {
  signup,
  login,
  logout,
  refresh,
  verifyEmail,
  resendVerification,
  forgotPassword,
  resetPassword,
};
