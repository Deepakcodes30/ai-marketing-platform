// The business's website, as ONE setting. It is entered in two places (Business details and Brand Setup) and used by both ad platforms (Meta sends people there when an ad has
// no link of its own; so does Google), so the two must never disagree. Both screens still show it, and saving either one saves both. Reading goes through here too, so code
// never has to choose which of the two to trust.
const { Organization, BrandProfile } = require('../models');

const clean = (v) => (typeof v === 'string' ? v.trim() : '');

// The website to send people to, or null.
const forOrganization = async (organizationId, { transaction } = {}) => {
  const organization = await Organization.findByPk(organizationId, { attributes: ['id', 'website'], transaction });
  if (clean(organization && organization.website)) return organization.website;
  const profile = await BrandProfile.findOne({ where: { organizationId }, attributes: ['id', 'website'], transaction });
  return clean(profile && profile.website) ? profile.website : null;
};

// A website was just saved on one side: put the same value on the other. Never creates a Brand Profile (that is the person's to start); an organization always exists.
const shareFrom = async (organizationId, website, { from, transaction } = {}) => {
  if (from !== 'organization') await Organization.update({ website }, { where: { id: organizationId }, transaction });
  if (from !== 'brandProfile') await BrandProfile.update({ website }, { where: { organizationId }, transaction });
};

// An Organization already loaded for something else: if its own website is blank, fill it (in memory only) from the Brand Setup one, so the Meta side never misses a website the
// Google side can see. No extra query when the organization has one.
const fillBlank = async (organization) => {
  if (organization && !clean(organization.website)) {
    const website = await forOrganization(organization.id);
    if (website) { if (typeof organization.setDataValue === 'function') organization.setDataValue('website', website); else organization.website = website; }
  }
  return organization;
};

module.exports = { forOrganization, shareFrom, fillBlank };
