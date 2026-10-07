const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const service = require('../services/cmo.service');

const org = (req) => req.params.organizationId;

const plan = catchAsync(async (req, res) => success(res, await service.getPlan(org(req), req.user.id)));
const refresh = catchAsync(async (req, res) => success(res, await service.refreshPlan(org(req), req.user.id)));
const history = catchAsync(async (req, res) => success(res, await service.listPlans(org(req), req.user.id, req.query)));

module.exports = { plan, refresh, history };
