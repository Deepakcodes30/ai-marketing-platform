const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const scriptService = require('../services/script.service');
const { generateScript } = require('../services/scriptGeneration.service');

const create = catchAsync(async (req, res) => {
  const script = await scriptService.createScript(req.params.organizationId, req.user.id, req.body);
  return success(res, { script }, null, 201);
});

const list = catchAsync(async (req, res) => {
  const scripts = await scriptService.listScripts(req.params.organizationId, req.user.id);
  return success(res, { scripts });
});

const update = catchAsync(async (req, res) => {
  const script = await scriptService.updateScript(
    req.params.organizationId,
    req.user.id,
    req.params.scriptId,
    req.body
  );
  return success(res, { script });
});

const remove = catchAsync(async (req, res) => {
  await scriptService.deleteScript(req.params.organizationId, req.user.id, req.params.scriptId);
  return success(res, { message: 'Script deleted.' });
});

const generate = catchAsync(async (req, res) => {
  const used = {};
  const script = await generateScript(req.params.organizationId, req.user.id, req.body, used);
  return success(res, { script, notes: used.pack ? used.pack.notes : [] });
});

module.exports = { create, list, update, remove, generate };
