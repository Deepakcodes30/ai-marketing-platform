const express = require('express');
const controller = require('../controllers/contentStrategy.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.post('/:organizationId/content-strategy/generate', requireFeature('content_strategy'), aiRateLimiter, creditGate('content_strategy'), controller.generate);
router.get('/:organizationId/content-strategy', requireFeature('content_strategy'), controller.list);
router.delete('/:organizationId/content-strategy/:strategyId', requireFeature('content_strategy'), controller.remove);

module.exports = router;
