const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const optimizationService = require('../services/optimization.service');
const executionService = require('../services/optimizationExecution.service');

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

module.exports = { getSettings, updateSetting, listActions, approveAndExecute, rejectAction };
