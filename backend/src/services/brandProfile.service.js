const path = require('path');
const { BrandProfile } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const normalizeWebsite = require('../utils/normalizeWebsite.util');
const { saveFile } = require('./storage');

// Anyone who can edit workspace-scoped content, not just owners — a brand
// profile is collaborative by nature (marketing team members fill it in).
const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const getBrandProfile = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  // Returning null (not throwing) when nothing has been created yet is
  // intentional — an empty brand profile is a normal, expected state.
  return BrandProfile.findOne({ where: { organizationId } });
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

  return profile;
};

const updateLogo = async (organizationId, userId, file) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const ext = path.extname(file.originalname) || '';
  const filename = `${organizationId}-${Date.now()}${ext}`;
  const { url } = await saveFile(file.buffer, { folder: 'logos', filename });

  const [profile] = await BrandProfile.findOrCreate({
    where: { organizationId },
    defaults: { organizationId },
  });

  profile.logoUrl = url;
  await profile.save();

  return profile;
};

module.exports = { getBrandProfile, upsertBrandProfile, updateLogo };
