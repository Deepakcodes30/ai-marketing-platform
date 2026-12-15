const express = require('express');
const controller = require('../controllers/contentBatch.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const { aiRateLimiter, videoRateLimiter, batchGenerationRateLimiter } = require('../middlewares/rateLimiter.middleware');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

// The request only checks and records the batch; a background worker makes the posts and takes each post's credits as it goes (contentBatch.service). So the gate here is a preflight:
// it only checks that the whole job can be paid for.
router.post('/:organizationId/content-batches', requireFeature('content_batch_generator'), batchGenerationRateLimiter, creditGate.preflight('content_batch_item', { quantity: (req) => Math.min(Math.max(Number(req.body && req.body.count) || 1, 1), 20) }), controller.generate);
router.post('/:organizationId/content-batch-items/:itemId/retry', requireFeature('content_batch_generator'), aiRateLimiter, creditGate.preflight('content_batch_item'), controller.retryItem);
router.get('/:organizationId/content-batch-items/ready', requireFeature('content_batch_generator'), controller.readyItems);
router.get('/:organizationId/content-batches', requireFeature('content_batch_generator'), controller.list);
router.get('/:organizationId/content-batches/:batchId', requireFeature('content_batch_generator'), controller.getOne);
router.post('/:organizationId/content-batch-items/:itemId/regenerate-hook', requireFeature('content_batch_generator'), aiRateLimiter, creditGate('content_item_hook'), controller.regenerateHook);
router.post('/:organizationId/content-batch-items/:itemId/regenerate-captions', requireFeature('content_batch_generator'), aiRateLimiter, creditGate('content_item_captions'), controller.regenerateCaptions);
router.post('/:organizationId/content-batch-items/:itemId/regenerate-creative', requireFeature('content_batch_generator'), aiRateLimiter, creditGate('content_item_creative'), controller.regenerateCreative);
router.post('/:organizationId/content-batch-items/:itemId/regenerate-video', requireFeature('content_batch_generator'), videoRateLimiter, creditGate('content_item_video'), controller.regenerateVideo);
router.post('/:organizationId/content-batch-items/:itemId/regenerate-carousel', requireFeature('content_batch_generator'), aiRateLimiter, creditGate('content_item_carousel'), controller.regenerateCarousel);
router.post('/:organizationId/content-batch-items/:itemId/switch-type', requireFeature('content_batch_generator'), videoRateLimiter, creditGate('content_item_switch'), controller.switchContentType);
router.post('/:organizationId/content-batch-items/:itemId/regenerate-audio', requireFeature('content_batch_generator'), aiRateLimiter, creditGate('content_item_audio'), controller.regenerateAudio);
router.post('/:organizationId/content-batch-items/:itemId/approve', requireFeature('content_batch_generator'), controller.approveAndSchedule);
router.post('/:organizationId/content-batches/:batchId/pause', requireFeature('content_batch_generator'), controller.pause);
router.post('/:organizationId/content-batches/:batchId/resume', requireFeature('content_batch_generator'), controller.resume);
router.delete('/:organizationId/content-batches/:batchId', requireFeature('content_batch_generator'), controller.remove);
router.post('/:organizationId/content-batches/:batchId/auto-schedule', requireFeature('content_batch_generator'), controller.autoSchedule);

module.exports = router;
