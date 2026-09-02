const crypto = require('crypto');
const env = require('../config/env');
const AppError = require('../errors/AppError');

const STATE_MAX_AGE_MS = 10 * 60 * 1000; // 10 minutes

// Signs a payload (e.g. organizationId+userId) plus a timestamp into an
// OAuth "state" param, so a callback (which the provider calls, not us)
// knows which workspace initiated the flow and can't be forged or
// replayed after 10 minutes. Shared across every Meta OAuth flow in this
// app (social accounts, ads accounts) rather than reimplemented per flow.
const signState = (payload) => {
  const json = JSON.stringify({ ...payload, timestamp: Date.now() });
  const b64 = Buffer.from(json).toString('base64url');
  const hmac = crypto.createHmac('sha256', env.jwt.accessSecret).update(b64).digest('base64url');
  return `${b64}.${hmac}`;
};

const verifyState = (state) => {
  const [b64, hmac] = (state || '').split('.');
  if (!b64 || !hmac) throw new AppError('Invalid or missing state parameter.', 400, 'VALIDATION_ERROR');

  const expectedHmac = crypto.createHmac('sha256', env.jwt.accessSecret).update(b64).digest('base64url');
  if (hmac !== expectedHmac) throw new AppError('Invalid state signature.', 400, 'VALIDATION_ERROR');

  const payload = JSON.parse(Buffer.from(b64, 'base64url').toString());
  if (Date.now() - payload.timestamp > STATE_MAX_AGE_MS) {
    throw new AppError('This connection attempt expired. Please try connecting again.', 400, 'VALIDATION_ERROR');
  }
  return payload;
};

module.exports = { signState, verifyState };
