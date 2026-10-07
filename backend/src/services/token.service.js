const crypto = require('crypto');
const { Op } = require('sequelize');
const { RefreshToken } = require('../models');
const { signAccessToken, signRefreshToken, verifyRefreshToken } = require('../utils/jwt.util');
const env = require('../config/env');

const hashRefreshToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

// Supports simple expiry strings like '30d', '15m', '1h', '45s'.
const msFromExpiry = (expiry) => {
  const match = /^(\d+)([smhd])$/.exec(expiry);
  if (!match) return 30 * 24 * 60 * 60 * 1000;
  const value = Number(match[1]);
  const multipliers = { s: 1000, m: 60000, h: 3600000, d: 86400000 };
  return value * multipliers[match[2]];
};

const issueTokenPair = async (user, meta = {}) => {
  const accessToken = signAccessToken({ sub: user.id });
  const refreshToken = signRefreshToken({ sub: user.id });

  await RefreshToken.create({
    userId: user.id,
    tokenHash: hashRefreshToken(refreshToken),
    userAgent: meta.userAgent || null,
    ipAddress: meta.ipAddress || null,
    expiresAt: new Date(Date.now() + msFromExpiry(env.jwt.refreshExpiry)),
  });

  return { accessToken, refreshToken };
};

// Rotation pattern: every refresh consumes the old token and the caller
// issues a brand new pair. This limits the damage if a refresh token is ever
// stolen, since a reused/old token is easy to detect (it'll already be revoked).
const rotateRefreshToken = async (rawRefreshToken) => {
  const payload = verifyRefreshToken(rawRefreshToken); // throws if invalid/expired
  const tokenHash = hashRefreshToken(rawRefreshToken);

  // One atomic UPDATE that only succeeds for a token that is still unrevoked and unexpired: simultaneous requests carrying the same
  // (stolen) token cannot each pass a check and each mint a new session, and no connection is held while waiting.
  const [consumed] = await RefreshToken.update(
    { revokedAt: new Date() },
    { where: { userId: payload.sub, tokenHash, revokedAt: null, expiresAt: { [Op.gt]: new Date() } } }
  );
  if (consumed !== 1) throw new Error('INVALID_REFRESH_TOKEN');

  return payload.sub;
};

const revokeRefreshToken = async (rawRefreshToken) => {
  const tokenHash = hashRefreshToken(rawRefreshToken);
  await RefreshToken.update({ revokedAt: new Date() }, { where: { tokenHash, revokedAt: null } });
};

// Used on password change / reset so every other logged-in session is
// forced to log in again with the new password.
const revokeAllUserTokens = async (userId) => {
  await RefreshToken.update({ revokedAt: new Date() }, { where: { userId, revokedAt: null } });
};

module.exports = {
  issueTokenPair,
  rotateRefreshToken,
  revokeRefreshToken,
  revokeAllUserTokens,
  hashRefreshToken,
};
