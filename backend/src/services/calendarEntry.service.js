const { CalendarEntry, ContentBatchItem, Hook, Caption, Creative, Video, Carousel, SocialPost } = require('../models');
const { Op } = require('sequelize');
const { assertMembership } = require('./organizationAccess.service');
const { isVideoMimeType, storedExtension } = require('../middlewares/upload.middleware');
const storage = require('./storage');
const { randomFilenameToken } = require('../utils/randomFilename.util');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

// A manually uploaded file becomes a real, completed Creative or Video
// record - the same records AI generation produces - so a manual entry
// can flow through exactly the same later steps (preview, scheduling)
// as an AI-generated one, rather than being a second, incompatible kind
// of media reference.
const uploadEntryMedia = async (organizationId, file) => {
  const isVideo = isVideoMimeType(file.mimetype);
  const ext = storedExtension(file);
  const { url } = await storage.saveFile(file.buffer, {
    folder: 'calendar-entries',
    filename: `manual-${randomFilenameToken()}.${ext}`,
  });
  if (isVideo) {
    const video = await Video.create({ organizationId, videoUrl: url, source: 'manual', status: 'completed' });
    return { creativeId: null, videoId: video.id };
  }
  const creative = await Creative.create({
    organizationId,
    creativeType: 'social_post',
    prompt: 'Manually uploaded',
    aspectRatio: 'original',
    imageUrl: url,
    reviewed: true,
    status: 'completed',
  });
  return { creativeId: creative.id, videoId: null };
};

const createEntry = async (organizationId, userId, data, file) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const source = data.source || 'manual';
  const approvalStatus = data.approvalStatus || (source === 'ai_generated' ? 'pending' : 'approved');

  const media = file ? await uploadEntryMedia(organizationId, file) : {};

  // Multiple platforms in one submission create one real entry per
  // platform, sharing the same uploaded media - each platform gets its
  // own real, independently schedulable record, matching how every
  // other multi-platform flow in this app already works (one Caption
  // per platform under a single generated item).
  const { platforms, platform, ...rest } = data;
  const targetPlatforms = platforms?.length ? platforms : [platform];
  if (!targetPlatforms.length || !targetPlatforms[0]) {
    throw new AppError('At least one platform is required.', 400, 'VALIDATION_ERROR');
  }

  const created = await Promise.all(
    targetPlatforms.map((p) =>
      CalendarEntry.create({ ...rest, platform: p, ...media, organizationId, source, approvalStatus })
    )
  );
  return targetPlatforms.length === 1 ? created[0] : created;
};

const listEntries = async (organizationId, userId, { from, to } = {}) => {
  await assertMembership(organizationId, userId);
  const where = { organizationId };
  if (from || to) {
    where.scheduledDate = {};
    if (from) where.scheduledDate[Op.gte] = from;
    if (to) where.scheduledDate[Op.lte] = to;
  }
  return CalendarEntry.findAll({
    where,
    order: [['scheduledDate', 'ASC']],
    include: [
      {
        model: ContentBatchItem,
        as: 'batchItem',
        include: [
          { model: Hook, as: 'hook' },
          { model: Caption, as: 'captions' },
          { model: Creative, as: 'creative' },
          { model: Video, as: 'video' },
          { model: Carousel, as: 'carousel' },
        ],
      },
      { model: Creative, as: 'creative' },
      { model: Video, as: 'video' },
      { model: SocialPost, as: 'posts', attributes: ['id', 'status', 'approvalStatus', 'platform', 'scheduledAt'], required: false }, // so the calendar can say "this one already has a post"
    ],
  });
};

const getEntry = async (organizationId, userId, entryId) => {
  await assertMembership(organizationId, userId);
  const entry = await CalendarEntry.findOne({ where: { id: entryId, organizationId } });
  if (!entry) throw new AppError('Calendar entry not found.', 404, 'NOT_FOUND');
  return entry;
};

const updateEntry = async (organizationId, userId, entryId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const entry = await CalendarEntry.findOne({ where: { id: entryId, organizationId } });
  if (!entry) throw new AppError('Calendar entry not found.', 404, 'NOT_FOUND');
  await entry.update(data);
  return entry;
};

const deleteEntry = async (organizationId, userId, entryId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const entry = await CalendarEntry.findOne({ where: { id: entryId, organizationId } });
  if (!entry) throw new AppError('Calendar entry not found.', 404, 'NOT_FOUND');
  await entry.destroy();
};

const duplicateEntry = async (organizationId, userId, entryId, overrides = {}) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const original = await CalendarEntry.findOne({ where: { id: entryId, organizationId } });
  if (!original) throw new AppError('Calendar entry not found.', 404, 'NOT_FOUND');

  const copy = original.toJSON();
  delete copy.id;
  delete copy.createdAt;
  delete copy.updatedAt;

  return CalendarEntry.create({
    ...copy,
    scheduledDate: overrides.scheduledDate || copy.scheduledDate,
    source: 'manual', // a duplicate is a fresh, user-owned copy, not AI output
    approvalStatus: 'approved',
  });
};

const deleteEntriesInRange = async (organizationId, userId, { from, to }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  if (!from || !to) throw new AppError('Both a start and end date are required.', 400, 'VALIDATION_ERROR');
  return CalendarEntry.destroy({
    where: { organizationId, scheduledDate: { [Op.gte]: from, [Op.lte]: to } },
  });
};

module.exports = { createEntry, listEntries, getEntry, updateEntry, deleteEntry, duplicateEntry, deleteEntriesInRange };
