const express = require('express');
const controller = require('../controllers/campaignPlanner.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { generatePlanSchema } = require('../validators/campaignPlanner.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/campaign-plans', requireFeature('ai_campaign_planner'), controller.list);
router.get('/:organizationId/campaign-plans/:planId', requireFeature('ai_campaign_planner'), controller.getOne);
router.post(
  '/:organizationId/campaign-plans/generate',
  requireFeature('ai_campaign_planner'),
  aiRateLimiter,
  validate(generatePlanSchema),
  creditGate('campaign_plan'), controller.generate
);
router.delete('/:organizationId/campaign-plans/:planId', requireFeature('ai_campaign_planner'), controller.remove);

module.exports = router;
