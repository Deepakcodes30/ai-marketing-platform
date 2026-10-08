const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const calendarEntryService = require('../services/calendarEntry.service');
const { generateCalendarPlan, regenerateEntry } = require('../services/calendarGeneration.service');

const create = catchAsync(async (req, res) => {
  const entry = await calendarEntryService.createEntry(req.params.organizationId, req.user.id, req.body, req.files?.[0]);
  return success(res, { entry }, null, 201);
});

const list = catchAsync(async (req, res) => {
  const entries = await calendarEntryService.listEntries(req.params.organizationId, req.user.id, {
    from: req.query.from,
    to: req.query.to,
  });
  return success(res, { entries });
});

const getOne = catchAsync(async (req, res) => {
  const entry = await calendarEntryService.getEntry(req.params.organizationId, req.user.id, req.params.entryId);
  return success(res, { entry });
});

const update = catchAsync(async (req, res) => {
  const entry = await calendarEntryService.updateEntry(
    req.params.organizationId,
    req.user.id,
    req.params.entryId,
    req.body
  );
  return success(res, { entry });
});

const remove = catchAsync(async (req, res) => {
  await calendarEntryService.deleteEntry(req.params.organizationId, req.user.id, req.params.entryId);
  return success(res, { message: 'Calendar entry deleted.' });
});

const removeRange = catchAsync(async (req, res) => {
  const count = await calendarEntryService.deleteEntriesInRange(req.params.organizationId, req.user.id, {
    from: req.query.from,
    to: req.query.to,
  });
  return success(res, { count });
});

const generate = catchAsync(async (req, res) => {
  const { entries, diversity } = await generateCalendarPlan(
    req.params.organizationId,
    req.user.id,
    req.body.startDate,
    req.body.days || 14
  );
  return success(res, { entries, diversity });
});

const bulkCreate = catchAsync(async (req, res) => {
  const created = [];
  for (const e of req.body.entries) {
    const entry = await calendarEntryService.createEntry(req.params.organizationId, req.user.id, {
      ...e,
      source: 'ai_generated',
    });
    created.push(entry);
  }
  return success(res, { entries: created }, null, 201);
});

const duplicate = catchAsync(async (req, res) => {
  const entry = await calendarEntryService.duplicateEntry(
    req.params.organizationId,
    req.user.id,
    req.params.entryId,
    req.body
  );
  return success(res, { entry }, null, 201);
});

const regenerate = catchAsync(async (req, res) => {
  const entry = await regenerateEntry(req.params.organizationId, req.user.id, req.params.entryId);
  return success(res, { entry });
});

module.exports = { create, list, getOne, update, remove, removeRange, generate, bulkCreate, duplicate, regenerate };
