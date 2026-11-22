const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const hookService = require('../services/hook.service');
const { generateHooks } = require('../services/hookGeneration.service');

const create = catchAsync(async (req, res) => {
  const hook = await hookService.createHook(req.params.organizationId, req.user.id, req.body);
  return success(res, { hook }, null, 201);
});

const list = catchAsync(async (req, res) => {
  const hooks = await hookService.listHooks(req.params.organizationId, req.user.id);
  return success(res, { hooks });
});

const update = catchAsync(async (req, res) => {
  const hook = await hookService.updateHook(req.params.organizationId, req.user.id, req.params.hookId, req.body);
  return success(res, { hook });
});

const remove = catchAsync(async (req, res) => {
  await hookService.deleteHook(req.params.organizationId, req.user.id, req.params.hookId);
  return success(res, { message: 'Hook deleted.' });
});

const generate = catchAsync(async (req, res) => {
  const used = {};
  const hooks = await generateHooks(req.params.organizationId, req.user.id, req.body.topic, req.body.pillarName, undefined, undefined, req.body, used);
  return success(res, { hooks, notes: used.pack ? used.pack.notes : [] });
});

const bulkCreate = catchAsync(async (req, res) => {
  const created = [];
  for (const h of req.body.hooks) {
    const hook = await hookService.createHook(req.params.organizationId, req.user.id, {
      ...h,
      source: 'ai_generated',
    });
    created.push(hook);
  }
  return success(res, { hooks: created }, null, 201);
});

module.exports = { create, list, update, remove, generate, bulkCreate };
