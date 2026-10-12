const express = require('express');
const controller = require('../controllers/creative.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { uploadMultiple } = require('../middlewares/upload.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { generateCreativeSchema, reviseCreativeSchema } = require('../validators/creative.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/creatives', requireFeature('creative_studio'), controller.list);
router.post('/:organizationId/creatives/generate', requireFeature('creative_studio'),
  aiRateLimiter,
  uploadMultiple('referenceImages', 3),
  validate(generateCreativeSchema),
  creditGate('creative_generate'), controller.generate
);

router.post('/:organizationId/creatives/:creativeId/regenerate', requireFeature('creative_studio'), aiRateLimiter, creditGate('creative_regenerate'), controller.regenerate);
router.post('/:organizationId/creatives/:creativeId/revise', requireFeature('creative_studio'),
  aiRateLimiter,
  validate(reviseCreativeSchema),
  creditGate('creative_revise'), controller.revise
);
router.patch('/:organizationId/creatives/:creativeId/reviewed', requireFeature('creative_studio'), controller.markReviewed);
router.get('/:organizationId/creatives/:creativeId/download', requireFeature('creative_studio'), controller.download);
router.delete('/:organizationId/creatives/:creativeId', requireFeature('creative_studio'), controller.remove);

module.exports = router;
