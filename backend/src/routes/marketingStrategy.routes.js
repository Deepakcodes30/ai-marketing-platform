const express = require('express');
const controller = require('../controllers/marketingStrategy.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { generateStrategySchema } = require('../validators/marketingStrategy.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/marketing-strategies', requireFeature('marketing_strategy'), controller.list);
router.post('/:organizationId/marketing-strategies/generate', requireFeature('marketing_strategy'),
  aiRateLimiter,
  validate(generateStrategySchema),
  creditGate('strategy_generate'), controller.generate
);
router.delete('/:organizationId/marketing-strategies/:strategyId', requireFeature('marketing_strategy'), controller.remove);

module.exports = router;
