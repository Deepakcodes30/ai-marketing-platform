const express = require('express');
const controller = require('../controllers/campaignBuilder.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { generateDraftSchema, updateAdSetSchema } = require('../validators/campaignBuilder.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/campaign-drafts', requireFeature('ai_campaign_builder'), controller.list);
router.get('/:organizationId/campaign-drafts/:draftId', requireFeature('ai_campaign_builder'), controller.getOne);
router.post(
  '/:organizationId/campaign-drafts/generate',
  requireFeature('ai_campaign_builder'),
  aiRateLimiter,
  validate(generateDraftSchema),
  controller.generate
);
router.patch(
  '/:organizationId/campaign-drafts/ad-sets/:adSetId',
  requireFeature('ai_campaign_builder'),
  validate(updateAdSetSchema),
  controller.updateAdSet
);
router.post('/:organizationId/campaign-drafts/:draftId/reject', requireFeature('ai_campaign_builder'), controller.reject);
router.post('/:organizationId/campaign-drafts/:draftId/approve', requireFeature('ai_campaign_builder'), controller.approve);

module.exports = router;
