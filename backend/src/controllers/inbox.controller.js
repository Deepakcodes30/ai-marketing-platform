const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const inboxService = require('../services/inbox.service');

const list = catchAsync(async (req, res) => {
  const items = await inboxService.listItems(req.params.organizationId, req.user.id, {
    type: req.query.type,
    status: req.query.status,
    classification: req.query.classification,
  });
  return success(res, { items });
});

const markStatus = catchAsync(async (req, res) => {
  const item = await inboxService.updateStatus(req.params.organizationId, req.user.id, req.params.itemId, req.body.status);
  return success(res, { item });
});

const suggestReply = catchAsync(async (req, res) => {
  const item = await inboxService.generateSuggestedReply(req.params.organizationId, req.user.id, req.params.itemId);
  return success(res, { item });
});

const sendReply = catchAsync(async (req, res) => {
  const item = await inboxService.sendReply(req.params.organizationId, req.user.id, req.params.itemId, req.body.reply);
  return success(res, { item });
});

const escalate = catchAsync(async (req, res) => {
  const item = await inboxService.escalateItem(req.params.organizationId, req.user.id, req.params.itemId);
  return success(res, { item });
});

const importToLanguageIntel = catchAsync(async (req, res) => {
  const result = await inboxService.importToLanguageIntelligence(req.params.organizationId, req.user.id);
  return success(res, result);
});

const syncNow = catchAsync(async (req, res) => {
  const count = await inboxService.syncNow(req.params.organizationId, req.user.id);
  return success(res, { newItemsCount: count });
});

module.exports = { list, markStatus, syncNow, suggestReply, sendReply, escalate, importToLanguageIntel };
