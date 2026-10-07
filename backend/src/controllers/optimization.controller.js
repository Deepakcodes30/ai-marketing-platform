const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const optimizationService = require('../services/optimization.service');
const executionService = require('../services/optimizationExecution.service');
const outcomeService = require('../services/actionOutcome.service');

const getThresholds = catchAsync(async (req, res) => success(res, await optimizationService.getThresholds(req.params.organizationId, req.user.id)));

const getSettings = catchAsync(async (req, res) => {
  const settings = await optimizationService.getSettings(req.params.organizationId, req.user.id);
  return success(res, { settings });
});

const updateSetting = catchAsync(async (req, res) => {
  const setting = await optimizationService.updateSetting(
    req.params.organizationId,
    req.user.id,
    req.params.actionType,
    req.body.approvalLevel
  );
  return success(res, { setting });
});

const listActions = catchAsync(async (req, res) => {
  const actions = await executionService.listActions(req.params.organizationId, req.user.id);
  return success(res, { actions });
});

const approveAndExecute = catchAsync(async (req, res) => {
  const action = await executionService.approveAndExecute(req.params.organizationId, req.user.id, req.params.actionId);
  return success(res, { action });
});

const rejectAction = catchAsync(async (req, res) => {
  const action = await executionService.rejectAction(req.params.organizationId, req.user.id, req.params.actionId);
  return success(res, { action });
});

const listOutcomes = catchAsync(async (req, res) => success(res, await outcomeService.listOutcomes(req.params.organizationId, req.user.id)));
const measureOutcomes = catchAsync(async (req, res) => success(res, await outcomeService.measureOutcomes(req.params.organizationId, req.user.id)));

module.exports = { getThresholds, getSettings, updateSetting, listActions, approveAndExecute, rejectAction, listOutcomes, measureOutcomes };
