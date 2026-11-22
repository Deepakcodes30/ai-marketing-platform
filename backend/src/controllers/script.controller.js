const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const scriptService = require('../services/script.service');
const { generateScript } = require('../services/scriptGeneration.service');
const { reviewVideo } = require('../services/qualityJudge/videoReview');
const { buildShotsFromScript } = require('../services/videoGeneration.service');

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
  // the script is reviewed before any video is made from it, on structure alone (no rendering): hook, pacing, coverage, claims
  let review = null;
  try {
    review = reviewVideo(script, buildShotsFromScript(script), { productName: used.pack && used.pack.facts.product ? used.pack.facts.product.name : null, voiceover: false, facts: used.pack ? used.pack.facts : null });
  } catch (err) { /* a review that cannot run is simply not shown */ }
  return success(res, { script, notes: used.pack ? used.pack.notes : [], review: review ? { status: review.status, overall: review.overall, reasons: review.reasons, claims: review.claims, notChecked: review.notChecked } : null });
});

module.exports = { create, list, update, remove, generate };
