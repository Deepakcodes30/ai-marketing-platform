const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const contentPillarService = require('../services/contentPillar.service');
const { generatePillarSuggestions } = require('../services/contentPillarGeneration.service');

const create = catchAsync(async (req, res) => {
  const pillar = await contentPillarService.createPillar(req.params.organizationId, req.user.id, req.body);
  return success(res, { pillar }, null, 201);
});

const list = catchAsync(async (req, res) => {
  const pillars = await contentPillarService.listPillars(req.params.organizationId, req.user.id);
  return success(res, { pillars });
});

const getOne = catchAsync(async (req, res) => {
  const pillar = await contentPillarService.getPillar(req.params.organizationId, req.user.id, req.params.pillarId);
  return success(res, { pillar });
});

const update = catchAsync(async (req, res) => {
  const pillar = await contentPillarService.updatePillar(
    req.params.organizationId,
    req.user.id,
    req.params.pillarId,
    req.body
  );
  return success(res, { pillar });
});

const remove = catchAsync(async (req, res) => {
  await contentPillarService.deletePillar(req.params.organizationId, req.user.id, req.params.pillarId);
  return success(res, { message: 'Content pillar deleted.' });
});

const generate = catchAsync(async (req, res) => {
  const pillars = await generatePillarSuggestions(req.params.organizationId, req.user.id);
  return success(res, { pillars });
});

const bulkCreate = catchAsync(async (req, res) => {
  const created = [];
  for (const p of req.body.pillars) {
    const pillar = await contentPillarService.createPillar(req.params.organizationId, req.user.id, {
      ...p,
      source: 'ai_generated',
    });
    created.push(pillar);
  }
  return success(res, { pillars: created }, null, 201);
});

module.exports = { create, list, getOne, update, remove, generate, bulkCreate };
