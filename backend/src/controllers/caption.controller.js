const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const captionService = require('../services/caption.service');
const { generateCaptions } = require('../services/captionGeneration.service');

const create = catchAsync(async (req, res) => {
  const caption = await captionService.createCaption(req.params.organizationId, req.user.id, req.body);
  return success(res, { caption }, null, 201);
});

const list = catchAsync(async (req, res) => {
  const captions = await captionService.listCaptions(req.params.organizationId, req.user.id);
  return success(res, { captions });
});

const update = catchAsync(async (req, res) => {
  const caption = await captionService.updateCaption(
    req.params.organizationId,
    req.user.id,
    req.params.captionId,
    req.body
  );
  return success(res, { caption });
});

const remove = catchAsync(async (req, res) => {
  await captionService.deleteCaption(req.params.organizationId, req.user.id, req.params.captionId);
  return success(res, { message: 'Caption deleted.' });
});

const generate = catchAsync(async (req, res) => {
  const captions = await generateCaptions(req.params.organizationId, req.user.id, req.body);
  return success(res, { captions });
});

const bulkCreate = catchAsync(async (req, res) => {
  const created = [];
  for (const c of req.body.captions) {
    const caption = await captionService.createCaption(req.params.organizationId, req.user.id, {
      ...c,
      source: 'ai_generated',
    });
    created.push(caption);
  }
  return success(res, { captions: created }, null, 201);
});

module.exports = { create, list, update, remove, generate, bulkCreate };
