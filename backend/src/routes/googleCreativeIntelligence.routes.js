const express = require('express');
const controller = require('../controllers/googleCreativeIntelligence.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.post('/:organizationId/google-creative-intelligence/analyze-all', requireFeature('google_creative_intelligence'), aiRateLimiter, creditGate('google_creative_analyze_all'), controller.analyzeAll);
router.post('/:organizationId/google-creative-intelligence/ads/:googleAdId/analyze', requireFeature('google_creative_intelligence'), aiRateLimiter, creditGate('google_creative_analyze_one'), controller.analyzeOne);
router.get('/:organizationId/google-creative-intelligence/report', requireFeature('google_creative_intelligence'), controller.getReport);
router.get('/:organizationId/google-ad-dna', requireFeature('google_creative_intelligence'), controller.listDna);
router.post('/:organizationId/google-ad-dna/generate', requireFeature('google_creative_intelligence'), aiRateLimiter, creditGate('google_ad_dna'), controller.generateDna);

module.exports = router;
