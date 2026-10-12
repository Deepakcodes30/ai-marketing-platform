const express = require('express');
const controller = require('../controllers/caption.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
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

router.get('/:organizationId/captions', requireFeature('captions'), controller.list);
router.post('/:organizationId/captions', requireFeature('captions'), validate(createCaptionSchema), controller.create);

router.post('/:organizationId/captions/generate', requireFeature('captions'),
  aiRateLimiter,
  validate(generateCaptionsSchema),
  creditGate('caption_generate'), controller.generate
);
router.post('/:organizationId/captions/bulk-create', requireFeature('captions'), validate(bulkCreateCaptionsSchema), controller.bulkCreate);

router.patch('/:organizationId/captions/:captionId', requireFeature('captions'), validate(updateCaptionSchema), controller.update);
router.delete('/:organizationId/captions/:captionId', requireFeature('captions'), controller.remove);

module.exports = router;
