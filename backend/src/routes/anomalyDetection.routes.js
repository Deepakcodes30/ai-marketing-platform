const express = require('express');
const controller = require('../controllers/anomalyDetection.controller');
const recommendationController = require('../controllers/anomalyRecommendation.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/anomalies', requireFeature('anomaly_detection'), controller.list);
router.get('/:organizationId/optimization-reviews', requireFeature('anomaly_detection'), controller.listReviews);
router.post('/:organizationId/anomalies/detect', requireFeature('anomaly_detection'), controller.detectAll);
router.patch('/:organizationId/anomalies/:anomalyId/dismiss', requireFeature('anomaly_detection'), controller.dismiss);
router.post(
  '/:organizationId/anomalies/generate-recommendations',
  requireFeature('ai_recommendations'),
  aiRateLimiter,
  creditGate('anomaly_recommend_all'), recommendationController.generateMissing
);
router.post(
  '/:organizationId/anomalies/:anomalyId/recommend',
  requireFeature('ai_recommendations'),
  aiRateLimiter,
  creditGate('anomaly_recommend_one'), recommendationController.generateOne
);

module.exports = router;
