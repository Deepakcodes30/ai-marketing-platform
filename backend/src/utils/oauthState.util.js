const crypto = require('crypto');
const env = require('../config/env');
const AppError = require('../errors/AppError');
const { OAuthState } = require('../models');

const STATE_MAX_AGE_MS = 10 * 60 * 1000; // 10 minutes

// Signs a payload (e.g. organizationId+userId) plus a timestamp and a
// real, single-use nonce into an OAuth "state" param, so a callback
// (which the provider calls, not us) knows which workspace initiated
// the flow, can't be forged, and - unlike a purely stateless
// signature+timestamp scheme - can't be replayed a second time within
// the validity window either, since the nonce is persisted and
// atomically consumed on first use. Shared across every Meta/Google
// OAuth flow in this app rather than reimplemented per flow.
const signState = async (payload) => {
  const nonce = crypto.randomBytes(24).toString('base64url');
  await OAuthState.create({ nonce });

  const json = JSON.stringify({ ...payload, nonce, timestamp: Date.now() });
  const b64 = Buffer.from(json).toString('base64url');
  const hmac = crypto.createHmac('sha256', env.jwt.accessSecret).update(b64).digest('base64url');
  return `${b64}.${hmac}`;
};

const verifyState = async (state) => {
  const [b64, hmac] = (state || '').split('.');
  if (!b64 || !hmac) throw new AppError('Invalid or missing state parameter.', 400, 'VALIDATION_ERROR');

  const expectedHmac = crypto.createHmac('sha256', env.jwt.accessSecret).update(b64).digest('base64url');
  if (hmac !== expectedHmac) throw new AppError('Invalid state signature.', 400, 'VALIDATION_ERROR');

  const payload = JSON.parse(Buffer.from(b64, 'base64url').toString());
  if (Date.now() - payload.timestamp > STATE_MAX_AGE_MS) {
    throw new AppError('This connection attempt expired. Please try connecting again.', 400, 'VALIDATION_ERROR');
  }

  // Atomic consume: an UPDATE that only affects a row still unused. A
  // genuine replay (or two near-simultaneous callbacks for the same
  // state) will see affectedCount 0 on every attempt after the first,
  // regardless of how the requests are timed relative to each other.
  const [affectedCount] = await OAuthState.update(
    { usedAt: new Date() },
    { where: { nonce: payload.nonce, usedAt: null } }
  );
  if (affectedCount === 0) {
    throw new AppError('This connection attempt has already been used or is invalid. Please try connecting again.', 400, 'VALIDATION_ERROR');
  }

  // these callbacks carry no sign-in, so a person suspended since they started is stopped here (their business: assertMembership in each callback)
  if (payload.userId) await require('../services/accountStatus.service').assertPersonActive(payload.userId);

  return payload;
};

module.exports = { signState, verifyState };
