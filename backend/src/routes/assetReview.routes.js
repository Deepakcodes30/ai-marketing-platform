const express = require('express');
const controller = require('../controllers/assetReview.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');

const { oneAtATime } = require('../middlewares/oneAtATime.middleware');

const router = express.Router();

router.use(authenticate);

router.get('/:organizationId/asset-reviews', controller.list);
router.get('/:organizationId/asset-reviews/held-posts', controller.held);
router.post('/:organizationId/asset-reviews/:versionId/approve', controller.approve);
router.post('/:organizationId/asset-reviews/:versionId/withdraw', controller.withdraw);
router.post('/:organizationId/asset-reviews/:versionId/retry', aiRateLimiter, oneAtATime, controller.retry); // free of credits
router.get('/:organizationId/asset-reviews/:versionId/history', controller.history);

module.exports = router;
