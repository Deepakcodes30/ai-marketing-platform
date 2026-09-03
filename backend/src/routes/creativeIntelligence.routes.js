const express = require('express');
const controller = require('../controllers/creativeIntelligence.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/creative-intelligence/report', requireFeature('creative_intelligence'), controller.getReport);
router.post(
  '/:organizationId/creative-intelligence/analyze-all',
  requireFeature('creative_intelligence'),
  aiRateLimiter,
  controller.analyzeAll
);
router.post(
  '/:organizationId/creative-intelligence/ads/:adId/analyze',
  requireFeature('creative_intelligence'),
  aiRateLimiter,
  controller.analyzeOne
);

module.exports = router;
