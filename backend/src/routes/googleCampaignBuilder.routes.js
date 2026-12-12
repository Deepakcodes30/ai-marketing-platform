const express = require('express');
const controller = require('../controllers/googleCampaignBuilder.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { updateRetailSchema, updateSitelinksSchema, generateDraftSchema, updateAssetGroupSchema, updateAdFinalUrlSchema, createConversionActionSchema, updateNegativeKeywordsSchema, updateDraftKeywordsSchema } = require('../validators/googleCampaignBuilder.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/google-campaign-drafts', requireFeature('google_campaign_builder'), controller.list);
// Declared before /:draftId so these literal paths are never read as a draft id.
router.get('/:organizationId/google-campaign-drafts/location-search', requireFeature('google_campaign_builder'), controller.locationSearch);
router.get('/:organizationId/google-campaign-drafts/conversion-setup', requireFeature('google_campaign_builder'), controller.conversionSetup);
router.post(
  '/:organizationId/google-campaign-drafts/conversion-actions',
  requireFeature('google_campaign_builder'),
  validate(createConversionActionSchema),
  controller.createConversionAction
);
router.get('/:organizationId/google-campaign-drafts/conversion-actions/:actionId/tag', requireFeature('google_campaign_builder'), controller.conversionActionTag);
router.get('/:organizationId/google-campaign-drafts/audiences', requireFeature('google_campaign_builder'), controller.audiences);
router.post('/:organizationId/google-campaign-drafts/youtube-videos/check', requireFeature('google_campaign_builder'), controller.checkVideos);
router.post('/:organizationId/google-campaign-drafts/:draftId/retry-asset-automation', requireFeature('google_campaign_builder'), controller.retryAssetAutomation);
router.post('/:organizationId/google-campaign-drafts/:draftId/rebuild-removed', requireFeature('google_campaign_builder'), controller.rebuildRemoved);
router.post('/:organizationId/google-campaign-drafts/:draftId/retry-ai-max', requireFeature('google_campaign_builder'), controller.retryAiMax);
router.patch('/:organizationId/google-campaign-drafts/:draftId/keywords', requireFeature('google_campaign_builder'), validate(updateDraftKeywordsSchema), controller.updateDraftKeywords);
router.patch('/:organizationId/google-campaign-drafts/:draftId/negative-keywords', requireFeature('google_campaign_builder'), validate(updateNegativeKeywordsSchema), controller.updateNegativeKeywords);
router.post('/:organizationId/google-campaign-drafts/:draftId/retry-conversion-goal', requireFeature('google_campaign_builder'), controller.retryConversionGoal);
router.get('/:organizationId/google-campaign-drafts/eligible-creatives', requireFeature('google_campaign_builder'), controller.eligibleCreatives);
router.patch(
  '/:organizationId/google-campaign-drafts/asset-groups/:assetGroupId',
  requireFeature('google_campaign_builder'),
  validate(updateAssetGroupSchema),
  controller.updateAssetGroup
);
router.patch(
  '/:organizationId/google-campaign-drafts/ads/:adId/final-url',
  requireFeature('google_campaign_builder'),
  validate(updateAdFinalUrlSchema),
  controller.updateAdFinalUrl
);
router.patch('/:organizationId/google-campaign-drafts/:draftId/retail', requireFeature('google_campaign_builder'), validate(updateRetailSchema), controller.updateRetail);
router.get('/:organizationId/google-campaign-drafts-merchants', requireFeature('google_campaign_builder'), controller.listMerchants);
router.patch('/:organizationId/google-campaign-drafts/:draftId/sitelinks', requireFeature('google_campaign_builder'), validate(updateSitelinksSchema), controller.updateSitelinks);
router.get('/:organizationId/google-campaign-drafts/:draftId/sitelink-suggestions', requireFeature('google_campaign_builder'), controller.sitelinkSuggestions);
router.get('/:organizationId/google-campaign-drafts/:draftId/review', requireFeature('google_campaign_builder'), controller.getReview);
router.post('/:organizationId/google-campaign-drafts/:draftId/ai-review', requireFeature('google_campaign_builder'), aiRateLimiter, creditGate('campaign_review'), controller.runAiReview);
router.get('/:organizationId/google-campaign-drafts/:draftId/decision-record', requireFeature('google_campaign_builder'), controller.getDecisionRecord);
router.get('/:organizationId/google-campaign-drafts/:draftId', requireFeature('google_campaign_builder'), controller.getOne);
router.post(
  '/:organizationId/google-campaign-drafts/generate',
  requireFeature('google_campaign_builder'),
  aiRateLimiter,
  validate(generateDraftSchema),
  creditGate('campaign_draft'), controller.generate
);
router.post('/:organizationId/google-campaign-drafts/:draftId/reject', requireFeature('google_campaign_builder'), controller.reject);
router.post('/:organizationId/google-campaign-drafts/:draftId/approve', requireFeature('google_campaign_builder'), controller.approve);

module.exports = router;
