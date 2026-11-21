const express = require('express');
const controller = require('../controllers/strategy.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { generateStrategySchema } = require('../validators/marketingStrategy.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

// One Strategy per business, two sections. Reading it needs only membership (the sections a plan does not include simply cannot be generated);
// each section is generated, and paid for, on its own. The plan features and credit prices are the same ones the two old pages used.
router.get('/:organizationId/strategy', controller.get);
router.post('/:organizationId/strategy/marketing/generate', requireFeature('marketing_strategy'),
  aiRateLimiter,
  validate(generateStrategySchema),
  creditGate('strategy_generate'), controller.generateMarketing
);
router.post('/:organizationId/strategy/content/generate', requireFeature('content_strategy'), aiRateLimiter, creditGate('content_strategy'), controller.generateContent);
router.delete('/:organizationId/strategy/versions/:versionId', controller.removeVersion);

module.exports = router;
