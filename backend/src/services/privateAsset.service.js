const path = require('path');
const env = require('../config/env');
const AppError = require('../errors/AppError');
const { signAssetAccess, verifyAssetAccess } = require('../utils/assetSigning.util');
const storage = require('./storage');
const { assertBusinessActive } = require('./accountStatus.service');
const { isReferenceKey, ownerOf } = require('../utils/referenceKey.util');

// Called whenever a service returns a private asset's URL to the
// frontend (e.g. a brand logo, a product photo) - never store or reuse
// a signed URL long-term, always mint a fresh one for the current
// response, since it's only valid for a short window.
const buildDisplayUrl = (organizationId, key) => {
  if (!key) return null;
  const { exp, sig } = signAssetAccess(organizationId, key);
  const encodedKey = encodeURIComponent(key);
  return `${env.appUrl}/api/v1/organizations/${organizationId}/private-assets/${encodedKey}?exp=${exp}&sig=${sig}`;
};

// The actual serving logic behind GET /organizations/:organizationId/private-assets/:key.
// Deliberately does NOT require a bearer token - an <img>/<video> tag
// can't send one - the signature itself (minted only after a real,
// authenticated request already passed assertMembership when the URL
// was built) is what stands in for authorization here.
const resolvePrivateAsset = async (organizationId, key, exp, sig) => {
  if (!verifyAssetAccess(organizationId, key, exp, sig)) {
    throw new AppError('This link has expired or is invalid.', 403, 'FORBIDDEN');
  }
  const reference = isReferenceKey(key);
  if (reference && ownerOf(key) !== Number(organizationId)) throw new AppError('Asset not found.', 404, 'NOT_FOUND');
  await assertBusinessActive(organizationId); // after the signature, so only the holder of a real link learns anything

  // Reference photos pass through this server: a redirect would hand out Cloudinary's own signed address, which does not run out.
  if (reference) {
    const photo = await storage.providerOf(key).readPrivate(key).catch(() => null);
    if (!photo) throw new AppError('Asset not found.', 404, 'NOT_FOUND');
    return { type: 'stream', buffer: photo };
  }

  if (env.storage.provider === 'cloudinary') {
    const resourceType = path.extname(key).match(/mp4|mov|webm/i) ? 'video' : 'image';
    return { type: 'redirect', url: storage.getSignedUrl(key, resourceType) };
  }

  const buffer = storage.readPrivateFile(key);
  if (!buffer) throw new AppError('Asset not found.', 404, 'NOT_FOUND');
  return { type: 'stream', buffer };
};

module.exports = { buildDisplayUrl, resolvePrivateAsset };
