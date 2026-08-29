const express = require('express');
const controller = require('../controllers/caption.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const {
  createCaptionSchema,
  updateCaptionSchema,
  generateCaptionsSchema,
  bulkCreateCaptionsSchema,
} = require('../validators/caption.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/captions', controller.list);
router.post('/:organizationId/captions', validate(createCaptionSchema), controller.create);

router.post(
  '/:organizationId/captions/generate',
  aiRateLimiter,
  validate(generateCaptionsSchema),
  controller.generate
);
router.post('/:organizationId/captions/bulk-create', validate(bulkCreateCaptionsSchema), controller.bulkCreate);

router.patch('/:organizationId/captions/:captionId', validate(updateCaptionSchema), controller.update);
router.delete('/:organizationId/captions/:captionId', controller.remove);

module.exports = router;
