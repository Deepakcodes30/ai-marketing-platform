const path = require('path');
const { randomFilenameToken } = require('../utils/randomFilename.util');
const { BrandProfile } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const normalizeWebsite = require('../utils/normalizeWebsite.util');
const { saveFile } = require('./storage');
const { buildDisplayUrl } = require('./privateAsset.service');
const businessWebsite = require('./businessWebsite.service');

// Anyone who can edit workspace-scoped content, not just owners — a brand
// profile is collaborative by nature (marketing team members fill it in).
const EDITOR_ROLES = ['owner', 'admin', 'editor'];

// The logoUrl column stores a private storage key, not a directly
// fetchable URL - a brand logo is only ever displayed in this app's own
// authenticated frontend, never fetched by an external platform, so it
// has no reason to be publicly reachable. This turns the stored key
// into a fresh, short-lived signed URL for whoever is asking right now.
const withDisplayLogoUrl = (profile, organizationId) => {
  if (!profile) return null;
  const plain = profile.toJSON ? profile.toJSON() : profile;
  return { ...plain, logoUrl: buildDisplayUrl(organizationId, plain.logoUrl) };
};

const getBrandProfile = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  // Returning null (not throwing) when nothing has been created yet is
  // intentional — an empty brand profile is a normal, expected state.
  const profile = await BrandProfile.findOne({ where: { organizationId } });
  return withDisplayLogoUrl(profile, organizationId);
};

const upsertBrandProfile = async (organizationId, userId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const payload = { ...data };
  if ('website' in payload) payload.website = normalizeWebsite(payload.website);

  const [profile, created] = await BrandProfile.findOrCreate({
    where: { organizationId },
    defaults: { organizationId, ...payload },
  });

  if (!created) {
    await profile.update(payload);
  }
  // the website is one setting for the whole business, shared with Business details
  if ('website' in payload) await businessWebsite.shareFrom(organizationId, profile.website, { from: 'brandProfile' });

  // the brand now says something about itself: if it has no voice yet, the platform drafts one for the owner to approve (never delays or fails this save)
  require('./brandVoice.service').draftVoiceInBackground(organizationId, userId);

  return withDisplayLogoUrl(profile, organizationId);
};

const updateLogo = async (organizationId, userId, file) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const ext = path.extname(file.originalname) || '';
  const filename = `${organizationId}-${randomFilenameToken()}${ext}`;
  const { key } = await saveFile(file.buffer, { folder: 'logos', filename, private: true });

  const [profile] = await BrandProfile.findOrCreate({
    where: { organizationId },
    defaults: { organizationId },
  });

  profile.logoUrl = key;
  await profile.save();

  return withDisplayLogoUrl(profile, organizationId);
};

module.exports = { getBrandProfile, upsertBrandProfile, updateLogo };
