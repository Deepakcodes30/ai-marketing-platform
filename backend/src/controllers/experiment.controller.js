const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const service = require('../services/experiment.service');

const org = (req) => req.params.organizationId;
const id = (req) => Number(req.params.experimentId);

const list = catchAsync(async (req, res) => success(res, await service.listExperiments(org(req), req.user.id, req.query)));
const suggestions = catchAsync(async (req, res) => success(res, await service.suggestExperiments(org(req), req.user.id)));
const get = catchAsync(async (req, res) => success(res, { experiment: await service.getExperiment(org(req), req.user.id, id(req)) }));
const create = catchAsync(async (req, res) => success(res, { experiment: await service.createExperiment(org(req), req.user.id, req.body) }, null, 201));
const start = catchAsync(async (req, res) => success(res, { experiment: await service.startExperiment(org(req), req.user.id, id(req)) }));
const stop = catchAsync(async (req, res) => success(res, { experiment: await service.stopExperiment(org(req), req.user.id, id(req)) }));
const evaluate = catchAsync(async (req, res) => success(res, { experiment: await service.evaluateOne(org(req), req.user.id, id(req)) }));

module.exports = { suggestions, list, get, create, start, stop, evaluate };
