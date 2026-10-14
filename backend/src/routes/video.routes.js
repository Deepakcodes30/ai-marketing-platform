const express = require('express');
const controller = require('../controllers/video.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { uploadAudio } = require('../middlewares/audioUpload.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { generateVideoSchema } = require('../validators/video.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/videos', requireFeature('video_generator'), controller.list);
router.get('/:organizationId/videos/spend-summary', requireFeature('video_generator'), controller.spendSummary);
router.post('/:organizationId/videos/generate', requireFeature('video_generator'),
  aiRateLimiter,
  uploadAudio('music'),
  validate(generateVideoSchema),
  creditGate('video_generate', { failedWhen: (b) => b && b.data && b.data.video && b.data.video.status === 'failed' }), controller.generate
);
router.delete('/:organizationId/videos/:videoId', requireFeature('video_generator'), controller.remove);

module.exports = router;
