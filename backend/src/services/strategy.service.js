const { Op, UniqueConstraintError } = require('sequelize');
const { Strategy } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const SECTIONS = ['marketing', 'content'];

// A business has ONE Strategy with two sections: marketing (positioning, channels, advertising, KPIs) and content (mix, frequency, platform plans).
// Every save is a new version that holds both sections, so what the AI reads, what the content calendar follows and what a campaign was planned under
// can never be two different strategies. Generating one section keeps the other exactly as it was.

const latestRow = (organizationId, where = {}) => Strategy.findOne({ where: { organizationId, ...where }, order: [['version', 'DESC']] });

// Saves a new version. `data` is the section's content; `goal` is the goal a marketing strategy was made for.
// Two requests racing for the same next number are settled by the unique (business, version) index: the loser reads again and takes the next one.
const saveSection = async (organizationId, section, { data, goal = null }) => {
  if (!SECTIONS.includes(section)) throw new Error(`unknown strategy section "${section}"`);
  const now = new Date();
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const prev = await latestRow(organizationId);
    const isMarketing = section === 'marketing';
    try {
      return await Strategy.create({
        organizationId,
        version: (prev?.version || 0) + 1,
        marketingVersion: isMarketing ? (await Strategy.max('marketingVersion', { where: { organizationId } }) || 0) + 1 : prev?.marketingVersion ?? null,
        contentVersion: isMarketing ? prev?.contentVersion ?? null : (await Strategy.max('contentVersion', { where: { organizationId } }) || 0) + 1,
        section: section,
        origin: 'generated',
        goal: isMarketing ? goal : prev?.goal ?? null,
        marketing: isMarketing ? data : prev?.marketing ?? null,
        content: isMarketing ? prev?.content ?? null : data,
        marketingAt: isMarketing ? now : prev?.marketingAt ?? null,
        contentAt: isMarketing ? prev?.contentAt ?? null : now,
      });
    } catch (err) {
      if (!(err instanceof UniqueConstraintError) || attempt === 3) throw err;
    }
  }
  return null;
};

// (a section exists exactly when it has a version number)
// The current marketing / content section as the rest of the app reads it ({ id, version, goal, strategy, createdAt }), or null when that section has
// never been made. `version` is the marketing (or content) strategy's own number - the one campaigns and plans are stamped with.
const currentMarketing = async (organizationId) => {
  const row = await latestRow(organizationId, { marketingVersion: { [Op.ne]: null } });
  return row ? { id: row.id, version: row.marketingVersion, goal: row.goal, strategy: row.marketing, createdAt: row.marketingAt } : null;
};
const currentContent = async (organizationId) => {
  const row = await latestRow(organizationId, { contentVersion: { [Op.ne]: null } });
  return row ? { id: row.id, version: row.contentVersion, strategy: row.content, createdAt: row.contentAt } : null;
};

const shape = (row) => ({
  id: row.id,
  version: row.version,
  section: row.section,
  origin: row.origin,
  goal: row.goal,
  marketing: row.marketing,
  content: row.content,
  marketingVersion: row.marketingVersion,
  contentVersion: row.contentVersion,
  marketingAt: row.marketingAt,
  contentAt: row.contentAt,
  createdAt: row.createdAt,
});

// The current Strategy plus the history (newest first), each version with both sections.
const getStrategy = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const rows = await Strategy.findAll({ where: { organizationId }, order: [['version', 'DESC']] });
  const versions = rows.map(shape);
  return { current: versions[0] || null, versions };
};

// Only the newest version can be removed (it steps the Strategy back to the one before). Older versions are history, and removing one would leave its text
// carried inside the versions after it.
const deleteVersion = async (organizationId, userId, versionId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const row = await Strategy.findOne({ where: { id: versionId, organizationId } });
  if (!row) throw new AppError('Strategy version not found.', 404, 'NOT_FOUND');
  const newest = await latestRow(organizationId);
  if (newest.id !== row.id) throw new AppError('Only the newest version can be removed. Older versions are kept as history.', 409, 'NOT_NEWEST_VERSION');
  await row.destroy();
};

module.exports = { saveSection, currentMarketing, currentContent, getStrategy, deleteVersion, SECTIONS };
