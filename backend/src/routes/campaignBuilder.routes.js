const express = require('express');
const controller = require('../controllers/campaignBuilder.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { generateDraftSchema, updateAdSetSchema, updateBudgetSchema, updateAdCreativeSchema, setAdPostSchema, updateAdDestinationSchema, updateAdCardLinksSchema, updateBiddingSchema, updateCatalogSchema } = require('../validators/campaignBuilder.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/campaign-drafts', requireFeature('ai_campaign_builder'), controller.list);
router.get('/:organizationId/campaign-drafts/available-creatives', requireFeature('ai_campaign_builder'), controller.listAvailableCreatives);
router.get('/:organizationId/campaign-drafts/eligible-pages', requireFeature('ai_campaign_builder'), controller.listEligiblePages);
router.get('/:organizationId/campaign-drafts/:draftId/existing-posts', requireFeature('ai_campaign_builder'), controller.listExistingPosts);
router.get('/:organizationId/campaign-drafts/:draftId/review', requireFeature('ai_campaign_builder'), controller.getReview);
router.post('/:organizationId/campaign-drafts/:draftId/ai-review', requireFeature('ai_campaign_builder'), aiRateLimiter, creditGate('campaign_review'), controller.runAiReview);
router.get('/:organizationId/campaign-drafts/:draftId/decision-record', requireFeature('ai_campaign_builder'), controller.getDecisionRecord);
router.get('/:organizationId/campaign-drafts/:draftId', requireFeature('ai_campaign_builder'), controller.getOne);
router.post(
  '/:organizationId/campaign-drafts/generate',
  requireFeature('ai_campaign_builder'),
  aiRateLimiter,
  validate(generateDraftSchema),
  creditGate('campaign_draft'), controller.generate
);
router.patch(
  '/:organizationId/campaign-drafts/ad-sets/:adSetId',
  requireFeature('ai_campaign_builder'),
  validate(updateAdSetSchema),
  controller.updateAdSet
);
router.patch(
  '/:organizationId/campaign-drafts/:draftId/budget',
  requireFeature('ai_campaign_builder'),
  validate(updateBudgetSchema),
  controller.updateBudget
);
router.patch(
  '/:organizationId/campaign-drafts/ads/:adId/creative',
  requireFeature('ai_campaign_builder'),
  validate(updateAdCreativeSchema),
  controller.updateAdCreative
);
// use a post that already exists on the Page / Instagram account as this ad
router.put(
  '/:organizationId/campaign-drafts/ads/:adId/existing-post',
  requireFeature('ai_campaign_builder'),
  validate(setAdPostSchema),
  controller.setAdPost
);
// make one new picture for this ad (credits go back if it does not come out)
router.post(
  '/:organizationId/campaign-drafts/ads/:adId/creative/regenerate',
  requireFeature('ai_campaign_builder'),
  aiRateLimiter,
  creditGate('creative_regenerate'),
  controller.regenerateAdCreative
);
router.patch(
  '/:organizationId/campaign-drafts/ads/:adId/destination',
  requireFeature('ai_campaign_builder'),
  validate(updateAdDestinationSchema),
  controller.updateAdDestination
);
router.patch(
  '/:organizationId/campaign-drafts/ads/:adId/card-links',
  requireFeature('ai_campaign_builder'),
  validate(updateAdCardLinksSchema),
  controller.updateAdCardLinks
);
router.patch(
  '/:organizationId/campaign-drafts/:draftId/bidding',
  requireFeature('ai_campaign_builder'),
  validate(updateBiddingSchema),
  controller.updateBidding
);
router.patch(
  '/:organizationId/campaign-drafts/:draftId/catalog',
  requireFeature('ai_campaign_builder'),
  validate(updateCatalogSchema),
  controller.updateCatalog
);
router.get('/:organizationId/campaign-drafts-catalogs', requireFeature('ai_campaign_builder'), controller.listCatalogs);
router.post('/:organizationId/campaign-drafts/:draftId/reject', requireFeature('ai_campaign_builder'), controller.reject);
router.post('/:organizationId/campaign-drafts/:draftId/approve', requireFeature('ai_campaign_builder'), controller.approve);

module.exports = router;
