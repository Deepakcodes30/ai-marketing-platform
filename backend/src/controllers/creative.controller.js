const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const creativeGeneration = require('../services/creativeGeneration.service');

const list = catchAsync(async (req, res) => {
  const creatives = await creativeGeneration.listCreatives(req.params.organizationId, req.user.id);
  return success(res, { creatives });
});

const generate = catchAsync(async (req, res) => {
  const { useBriefPipeline, headline, subline, candidates, ...rest } = req.body;
  const data = { ...rest, includeLogo: req.body.includeLogo !== 'false' };
  // the pipeline is opt-in, and only through these three validated fields
  const options = useBriefPipeline === 'true'
    ? { composeBrief: true, concept: { topic: data.prompt, pillarName: data.pillarName }, overlay: { headline: headline || '', subline: subline || '' } }
    : {};
  if (candidates) options.candidates = Number(candidates); // can only lower the number of pictures made (the service caps it at 3)
  const creatives = await creativeGeneration.generateCreative(
    req.params.organizationId,
    req.user.id,
    data,
    req.files,
    options
  );
  return success(res, { creatives }, null, 201);
});

const regenerate = catchAsync(async (req, res) => {
  const creative = await creativeGeneration.regenerateCreative(
    req.params.organizationId,
    req.user.id,
    req.params.creativeId
  );
  return success(res, { creative });
});

const revise = catchAsync(async (req, res) => {
  const creative = await creativeGeneration.reviseCreative(
    req.params.organizationId,
    req.user.id,
    req.params.creativeId,
    req.body.instruction
  );
  return success(res, { creative });
});

const markReviewed = catchAsync(async (req, res) => {
  const creative = await creativeGeneration.markReviewed(req.params.organizationId, req.user.id, req.params.creativeId);
  return success(res, { creative });
});

const remove = catchAsync(async (req, res) => {
  await creativeGeneration.deleteCreative(req.params.organizationId, req.user.id, req.params.creativeId);
  return success(res, { message: 'Creative deleted.' });
});

const download = catchAsync(async (req, res) => {
  const format = req.query.format === 'jpg' ? 'jpg' : 'png';
  const { buffer, mimeType, extension } = await creativeGeneration.downloadCreative(
    req.params.organizationId,
    req.user.id,
    req.params.creativeId,
    format
  );
  res.setHeader('Content-Type', mimeType);
  res.setHeader('Content-Disposition', `attachment; filename="creative-${req.params.creativeId}.${extension}"`);
  res.send(buffer);
});

module.exports = { list, generate, regenerate, revise, markReviewed, remove, download };
