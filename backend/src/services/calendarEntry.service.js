const { CalendarEntry, ContentBatchItem, Hook, Caption, Creative, Video, Carousel } = require('../models');
const { Op } = require('sequelize');
const { assertMembership } = require('./organizationAccess.service');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const createEntry = async (organizationId, userId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const source = data.source || 'manual';
  const approvalStatus = data.approvalStatus || (source === 'ai_generated' ? 'pending' : 'approved');
  return CalendarEntry.create({ ...data, organizationId, source, approvalStatus });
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

module.exports = { createEntry, listEntries, getEntry, updateEntry, deleteEntry, duplicateEntry };
