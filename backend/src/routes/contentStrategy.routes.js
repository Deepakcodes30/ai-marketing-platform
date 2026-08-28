const express = require('express');
const controller = require('../controllers/contentStrategy.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.post('/:organizationId/content-strategy/generate', aiRateLimiter, controller.generate);
router.get('/:organizationId/content-strategy', controller.list);
router.delete('/:organizationId/content-strategy/:strategyId', controller.remove);

module.exports = router;
