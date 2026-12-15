const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const existingPosts = require('../services/campaignExistingPost.service');
const campaignBuilderService = require('../services/campaignBuilder.service');

const generate = catchAsync(async (req, res) => {
  const draft = await campaignBuilderService.generateDraft(req.params.organizationId, req.user.id, req.body);
  return success(res, { draft }, null, 201);
});

const list = catchAsync(async (req, res) => {
  const drafts = await campaignBuilderService.listDrafts(req.params.organizationId, req.user.id);
  return success(res, { drafts });
});

const getDecisionRecord = catchAsync(async (req, res) => {
  const decisionRecord = await campaignBuilderService.getDecisionRecord(req.params.organizationId, req.user.id, req.params.draftId);
  return success(res, { decisionRecord });
});

const getOne = catchAsync(async (req, res) => {
  const draft = await campaignBuilderService.getDraft(req.params.organizationId, req.user.id, req.params.draftId);
  return success(res, { draft });
});

const updateAdSet = catchAsync(async (req, res) => {
  const adSet = await campaignBuilderService.updateAdSet(req.params.organizationId, req.user.id, req.params.adSetId, req.body);
  return success(res, { adSet });
});

const updateBudget = catchAsync(async (req, res) => {
  const draft = await campaignBuilderService.updateBudget(req.params.organizationId, req.user.id, req.params.draftId, req.body);
  return success(res, { draft });
});

const listExistingPosts = catchAsync(async (req, res) => {
  const result = await existingPosts.listPosts(req.params.organizationId, req.user.id, req.params.draftId, String(req.query.platform || ''));
  return success(res, result);
});

const setAdPost = catchAsync(async (req, res) => {
  const ad = await existingPosts.setAdPost(req.params.organizationId, req.user.id, req.params.adId, req.body);
  return success(res, { ad });
});

const regenerateAdCreative = catchAsync(async (req, res) => {
  const ad = await campaignBuilderService.regenerateDraftAdCreative(req.params.organizationId, req.user.id, req.params.adId);
  return success(res, { ad });
});

const updateAdCreative = catchAsync(async (req, res) => {
  const ad = await campaignBuilderService.updateDraftAdCreative(req.params.organizationId, req.user.id, req.params.adId, req.body);
  return success(res, { ad });
});

const updateAdDestination = catchAsync(async (req, res) => {
  const ad = await campaignBuilderService.updateDraftAdDestination(req.params.organizationId, req.user.id, req.params.adId, req.body);
  return success(res, { ad });
});

const listAvailableCreatives = catchAsync(async (req, res) => {
  const assets = await campaignBuilderService.listAvailableCreatives(req.params.organizationId, req.user.id);
  return success(res, assets);
});

const listEligiblePages = catchAsync(async (req, res) => {
  const pages = await campaignBuilderService.listEligiblePages(req.params.organizationId, req.user.id, req.query.adAccountId);
  return success(res, { pages });
});

const reject = catchAsync(async (req, res) => {
  const draft = await campaignBuilderService.rejectDraft(req.params.organizationId, req.user.id, req.params.draftId);
  return success(res, { draft });
});

const approve = catchAsync(async (req, res) => {
  const draft = await campaignBuilderService.approveDraft(req.params.organizationId, req.user.id, req.params.draftId);
  return success(res, { draft });
});

const getReview = catchAsync(async (req, res) => {
  const review = await require('../services/campaignScorecard.service').reviewDraft('meta', req.params.organizationId, req.user.id, req.params.draftId);
  return success(res, review);
});

const runAiReview = catchAsync(async (req, res) => {
  const aiReview = await require('../services/campaignScorecard.service').runAiReview('meta', req.params.organizationId, req.user.id, req.params.draftId);
  return success(res, { aiReview });
});

const updateAdCardLinks = catchAsync(async (req, res) => {
  const draft = await campaignBuilderService.updateDraftAdCardLinks(req.params.organizationId, req.user.id, req.params.adId, req.body);
  return success(res, { draft });
});

const updateBidding = catchAsync(async (req, res) => {
  const draft = await campaignBuilderService.updateDraftBidding(req.params.organizationId, req.user.id, req.params.draftId, req.body);
  return success(res, { draft });
});

const updateCatalog = catchAsync(async (req, res) => {
  const draft = await campaignBuilderService.updateDraftCatalog(req.params.organizationId, req.user.id, req.params.draftId, req.body);
  return success(res, { draft });
});

const listCatalogs = catchAsync(async (req, res) => {
  const catalogs = await campaignBuilderService.listCatalogs(req.params.organizationId, req.user.id, req.query.adAccountId);
  return success(res, { catalogs });
});

module.exports = { updateCatalog, listCatalogs, updateAdCardLinks, updateBidding, updateAdDestination,
  getReview,
  runAiReview, generate, list, getOne, getDecisionRecord, updateAdSet, updateBudget, updateAdCreative, regenerateAdCreative, listExistingPosts, setAdPost, listAvailableCreatives, listEligiblePages, reject, approve };
