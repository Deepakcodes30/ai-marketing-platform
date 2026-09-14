const express = require('express');
const controller = require('../controllers/contentBatch.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const { aiRateLimiter, videoRateLimiter, batchGenerationRateLimiter } = require('../middlewares/rateLimiter.middleware');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.post('/:organizationId/content-batches', requireFeature('content_batch_generator'), batchGenerationRateLimiter, controller.generate);
router.get('/:organizationId/content-batches', requireFeature('content_batch_generator'), controller.list);
router.get('/:organizationId/content-batches/:batchId', requireFeature('content_batch_generator'), controller.getOne);
router.post('/:organizationId/content-batch-items/:itemId/regenerate-hook', requireFeature('content_batch_generator'), aiRateLimiter, controller.regenerateHook);
router.post('/:organizationId/content-batch-items/:itemId/regenerate-captions', requireFeature('content_batch_generator'), aiRateLimiter, controller.regenerateCaptions);
router.post('/:organizationId/content-batch-items/:itemId/regenerate-creative', requireFeature('content_batch_generator'), aiRateLimiter, controller.regenerateCreative);
router.post('/:organizationId/content-batch-items/:itemId/regenerate-video', requireFeature('content_batch_generator'), videoRateLimiter, controller.regenerateVideo);
router.post('/:organizationId/content-batch-items/:itemId/regenerate-carousel', requireFeature('content_batch_generator'), aiRateLimiter, controller.regenerateCarousel);
router.post('/:organizationId/content-batch-items/:itemId/switch-type', requireFeature('content_batch_generator'), videoRateLimiter, controller.switchContentType);
router.post('/:organizationId/content-batch-items/:itemId/regenerate-audio', requireFeature('content_batch_generator'), aiRateLimiter, controller.regenerateAudio);
router.post('/:organizationId/content-batch-items/:itemId/approve', requireFeature('content_batch_generator'), controller.approveAndSchedule);
router.post('/:organizationId/content-batches/:batchId/auto-schedule', requireFeature('content_batch_generator'), controller.autoSchedule);

module.exports = router;
