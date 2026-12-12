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

const getDecisionRecord = catchAsync(async (req, res) => {
  const decisionRecord = await service.getDecisionRecord(req.params.organizationId, req.user.id, req.params.draftId);
  return success(res, { decisionRecord });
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

const updateAdFinalUrl = catchAsync(async (req, res) => {
  const draft = await service.updateAdFinalUrl(req.params.organizationId, req.user.id, req.params.adId, req.body);
  return success(res, { draft });
});

const updateSitelinks = catchAsync(async (req, res) => {
  const draft = await service.updateDraftSitelinks(req.params.organizationId, req.user.id, req.params.draftId, req.body);
  return success(res, { draft });
});

const sitelinkSuggestions = catchAsync(async (req, res) => {
  const suggestions = await service.getSitelinkSuggestions(req.params.organizationId, req.user.id, req.params.draftId);
  return success(res, { suggestions });
});

const updateAssetGroup = catchAsync(async (req, res) => {
  const draft = await service.updateAssetGroup(req.params.organizationId, req.user.id, req.params.assetGroupId, req.body);
  return success(res, { draft });
});

const eligibleCreatives = catchAsync(async (req, res) => {
  const creatives = await service.listEligibleCreatives(req.params.organizationId, req.user.id);
  return success(res, creatives);
});

const conversionSetup = catchAsync(async (req, res) => {
  const view = await service.getConversionSetupView(req.params.organizationId, req.user.id, {
    adAccountId: Number(req.query.adAccountId),
    goalType: req.query.goalType,
    businessGoal: req.query.businessGoal,
  });
  return success(res, view);
});

const retryConversionGoal = catchAsync(async (req, res) => {
  const draft = await service.retryConversionGoal(req.params.organizationId, req.user.id, req.params.draftId);
  return success(res, { draft });
});

const createConversionAction = catchAsync(async (req, res) => {
  const result = await service.createConversionActionForAccount(req.params.organizationId, req.user.id, req.body);
  return success(res, result);
});

const conversionActionTag = catchAsync(async (req, res) => {
  const result = await service.getConversionActionTag(req.params.organizationId, req.user.id, { adAccountId: Number(req.query.adAccountId), actionId: req.params.actionId });
  return success(res, result);
});

const locationSearch = catchAsync(async (req, res) => {
  const result = await service.searchLocationsForAccount(req.params.organizationId, req.user.id, {
    adAccountId: Number(req.query.adAccountId),
    q: req.query.q,
    kind: req.query.kind,
    countryCode: req.query.countryCode,
  });
  return success(res, result);
});

const updateNegativeKeywords = catchAsync(async (req, res) => {
  const draft = await service.updateNegativeKeywords(req.params.organizationId, req.user.id, req.params.draftId, req.body);
  return success(res, { draft });
});

const updateDraftKeywords = catchAsync(async (req, res) => {
  const draft = await service.updateDraftKeywords(req.params.organizationId, req.user.id, req.params.draftId, req.body);
  return success(res, { draft });
});

const retryAiMax = catchAsync(async (req, res) => {
  const draft = await service.retryAiMax(req.params.organizationId, req.user.id, req.params.draftId);
  return success(res, { draft });
});

const audiences = catchAsync(async (req, res) => {
  const result = await service.listAudiencesForAccount(req.params.organizationId, req.user.id, { adAccountId: Number(req.query.adAccountId) });
  return success(res, result);
});

const checkVideos = catchAsync(async (req, res) => {
  const result = await service.checkVideosForPerson(req.params.organizationId, req.user.id, { videos: req.body.videos });
  return success(res, result);
});

const retryAssetAutomation = catchAsync(async (req, res) => {
  const draft = await service.retryAssetAutomation(req.params.organizationId, req.user.id, req.params.draftId);
  return success(res, { draft });
});

const rebuildRemoved = catchAsync(async (req, res) => {
  const result = await service.rebuildRemoved(req.params.organizationId, req.user.id, req.params.draftId, { confirm: req.body?.confirm === true });
  return success(res, result);
});

const getReview = catchAsync(async (req, res) => {
  const review = await require('../services/campaignScorecard.service').reviewDraft('google', req.params.organizationId, req.user.id, req.params.draftId);
  return success(res, review);
});

const runAiReview = catchAsync(async (req, res) => {
  const aiReview = await require('../services/campaignScorecard.service').runAiReview('google', req.params.organizationId, req.user.id, req.params.draftId);
  return success(res, { aiReview });
});

const updateRetail = catchAsync(async (req, res) => {
  const draft = await service.updateDraftRetail(req.params.organizationId, req.user.id, req.params.draftId, req.body);
  return success(res, { draft });
});

const listMerchants = catchAsync(async (req, res) => {
  const merchants = await service.listMerchantCenters(req.params.organizationId, req.user.id, req.query.adAccountId);
  return success(res, { merchants });
});

module.exports = { updateRetail, listMerchants, updateAdFinalUrl, updateSitelinks, sitelinkSuggestions,
  getReview,
  runAiReview, rebuildRemoved, getDecisionRecord, audiences, checkVideos, retryAssetAutomation, retryAiMax, updateDraftKeywords, updateNegativeKeywords, locationSearch, generate, list, getOne, reject, approve, updateAssetGroup, eligibleCreatives, conversionSetup, retryConversionGoal, createConversionAction, conversionActionTag };
