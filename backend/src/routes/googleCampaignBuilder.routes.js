const express = require('express');
const controller = require('../controllers/googleCampaignBuilder.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { generateDraftSchema } = require('../validators/googleCampaignBuilder.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/google-campaign-drafts', requireFeature('google_campaign_builder'), controller.list);
router.get('/:organizationId/google-campaign-drafts/:draftId', requireFeature('google_campaign_builder'), controller.getOne);
router.post(
  '/:organizationId/google-campaign-drafts/generate',
  requireFeature('google_campaign_builder'),
  aiRateLimiter,
  validate(generateDraftSchema),
  controller.generate
);
router.post('/:organizationId/google-campaign-drafts/:draftId/reject', requireFeature('google_campaign_builder'), controller.reject);
router.post('/:organizationId/google-campaign-drafts/:draftId/approve', requireFeature('google_campaign_builder'), controller.approve);

module.exports = router;
