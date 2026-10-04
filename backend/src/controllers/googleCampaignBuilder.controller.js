const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const service = require('../services/googleCampaignBuilder.service');

const generate = catchAsync(async (req, res) => {
  const draft = await service.generateDraft(req.params.organizationId, req.user.id, req.body);
  return success(res, { draft }, null, 201);
});

const list = catchAsync(async (req, res) => {
  const drafts = await service.listDrafts(req.params.organizationId, req.user.id);
  return success(res, { drafts });
});

const getOne = catchAsync(async (req, res) => {
  const draft = await service.getDraft(req.params.organizationId, req.user.id, req.params.draftId);
  return success(res, { draft });
});

const reject = catchAsync(async (req, res) => {
  await service.rejectDraft(req.params.organizationId, req.user.id, req.params.draftId);
  return success(res, { message: 'Draft rejected.' });
});

const approve = catchAsync(async (req, res) => {
  const draft = await service.approveDraft(req.params.organizationId, req.user.id, req.params.draftId);
  return success(res, { draft });
});

const updateAssetGroup = catchAsync(async (req, res) => {
  const draft = await service.updateAssetGroup(req.params.organizationId, req.user.id, req.params.assetGroupId, req.body);
  return success(res, { draft });
});

const eligibleCreatives = catchAsync(async (req, res) => {
  const creatives = await service.listEligibleCreatives(req.params.organizationId, req.user.id);
  return success(res, creatives);
});

module.exports = { generate, list, getOne, reject, approve, updateAssetGroup, eligibleCreatives };
