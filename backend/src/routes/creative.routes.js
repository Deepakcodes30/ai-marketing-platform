const express = require('express');
const controller = require('../controllers/creative.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { uploadMultiple } = require('../middlewares/upload.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { generateCreativeSchema } = require('../validators/creative.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/creatives', controller.list);
router.post(
  '/:organizationId/creatives/generate',
  aiRateLimiter,
  uploadMultiple('referenceImages', 3),
  validate(generateCreativeSchema),
  controller.generate
);
router.delete('/:organizationId/creatives/:creativeId', controller.remove);

module.exports = router;
