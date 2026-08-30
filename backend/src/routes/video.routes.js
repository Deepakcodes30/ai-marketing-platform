const express = require('express');
const controller = require('../controllers/video.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { uploadMultiple } = require('../middlewares/upload.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { generateVideoSchema } = require('../validators/video.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/videos', controller.list);
router.post(
  '/:organizationId/videos/generate',
  aiRateLimiter,
  uploadMultiple('music', 1),
  validate(generateVideoSchema),
  controller.generate
);
router.delete('/:organizationId/videos/:videoId', controller.remove);

module.exports = router;
