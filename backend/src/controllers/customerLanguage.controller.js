const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const customerLanguageService = require('../services/customerLanguage.service');

const createEntry = catchAsync(async (req, res) => {
  const entry = await customerLanguageService.createEntry(req.params.organizationId, req.user.id, req.body);
  return success(res, { entry }, null, 201);
});

const bulkCreateEntries = catchAsync(async (req, res) => {
  const entries = await customerLanguageService.bulkCreateEntries(
    req.params.organizationId,
    req.user.id,
    req.body.sourceType,
    req.body.contents
  );
  return success(res, { entries }, null, 201);
});

const listEntries = catchAsync(async (req, res) => {
  const entries = await customerLanguageService.listEntries(
    req.params.organizationId,
    req.user.id,
    req.query.sourceType
  );
  return success(res, { entries });
});

const deleteEntry = catchAsync(async (req, res) => {
  await customerLanguageService.deleteEntry(req.params.organizationId, req.user.id, req.params.entryId);
  return success(res, { message: 'Entry deleted.' });
});

const analyze = catchAsync(async (req, res) => {
  const report = await customerLanguageService.analyzeLanguage(req.params.organizationId, req.user.id);
  return success(res, { report }, null, 201);
});

const listReports = catchAsync(async (req, res) => {
  const reports = await customerLanguageService.listReports(req.params.organizationId, req.user.id);
  return success(res, { reports });
});

module.exports = { createEntry, bulkCreateEntries, listEntries, deleteEntry, analyze, listReports };
