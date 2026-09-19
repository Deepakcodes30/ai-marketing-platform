const crypto = require('crypto');
const env = require('../config/env');

const SIGNED_URL_TTL_MS = 60 * 60 * 1000; // 1 hour - long enough for a page load, short enough that a leaked/cached link doesn't work indefinitely

// A private asset can't be a plain static URL (the whole point is that
// it isn't publicly reachable), but <img>/<video> tags can't send an
// Authorization header either. This signs {organizationId, key, exp}
// so the resulting URL is self-verifying: anyone with the link can
// view it within the window, matching how most signed-URL asset
// delivery works, without needing a live session for every image on
// a page.
const signAssetAccess = (organizationId, key) => {
  const exp = Date.now() + SIGNED_URL_TTL_MS;
  const payload = `${organizationId}:${key}:${exp}`;
  const sig = crypto.createHmac('sha256', env.jwt.accessSecret).update(payload).digest('base64url');
  return { exp, sig };
};

const verifyAssetAccess = (organizationId, key, exp, sig) => {
  if (!exp || !sig) return false;
  if (Date.now() > Number(exp)) return false;
  const payload = `${organizationId}:${key}:${exp}`;
  const expectedSig = crypto.createHmac('sha256', env.jwt.accessSecret).update(payload).digest('base64url');
  // Constant-time comparison - a signature check is exactly the kind of
  // thing that shouldn't leak timing information about how much of the
  // guess was correct.
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

module.exports = { signAssetAccess, verifyAssetAccess, SIGNED_URL_TTL_MS };
