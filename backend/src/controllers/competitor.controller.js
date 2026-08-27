const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const competitorService = require('../services/competitor.service');
const { suggestCompetitors } = require('../services/competitorSuggestion.service');

const create = catchAsync(async (req, res) => {
  const competitor = await competitorService.createCompetitor(req.params.organizationId, req.user.id, req.body);
  return success(res, { competitor }, null, 201);
});

const list = catchAsync(async (req, res) => {
  const competitors = await competitorService.listCompetitors(req.params.organizationId, req.user.id);
  return success(res, { competitors });
});

const getOne = catchAsync(async (req, res) => {
  const competitor = await competitorService.getCompetitor(
    req.params.organizationId,
    req.user.id,
    req.params.competitorId
  );
  return success(res, { competitor });
});

const remove = catchAsync(async (req, res) => {
  await competitorService.deleteCompetitor(req.params.organizationId, req.user.id, req.params.competitorId);
  return success(res, { message: 'Competitor deleted.' });
});

const analyze = catchAsync(async (req, res) => {
  const report = await competitorService.analyzeCompetitor(
    req.params.organizationId,
    req.user.id,
    req.params.competitorId
  );
  return success(res, { report }, null, 201);
});

const suggest = catchAsync(async (req, res) => {
  const suggestions = await suggestCompetitors(req.params.organizationId, req.user.id);
  return success(res, { suggestions });
});

const bulkCreate = catchAsync(async (req, res) => {
  const created = [];
  for (const c of req.body.competitors) {
    const competitor = await competitorService.createCompetitor(req.params.organizationId, req.user.id, {
      name: c.name,
      website: c.website || null,
      source: 'ai_suggested',
    });
    created.push(competitor);
  }
  return success(res, { competitors: created }, null, 201);
});

module.exports = { create, list, getOne, remove, analyze, suggest, bulkCreate };
