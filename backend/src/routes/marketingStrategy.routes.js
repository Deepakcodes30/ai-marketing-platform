const express = require('express');
const controller = require('../controllers/marketingStrategy.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { generateStrategySchema } = require('../validators/marketingStrategy.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/marketing-strategies', controller.list);
router.post(
  '/:organizationId/marketing-strategies/generate',
  aiRateLimiter,
  validate(generateStrategySchema),
  controller.generate
);
router.delete('/:organizationId/marketing-strategies/:strategyId', controller.remove);

module.exports = router;
