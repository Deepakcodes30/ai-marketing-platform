const express = require('express');
const controller = require('../controllers/creative.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');

// A picture request can answer 201/200 and still say the work failed (every candidate failed, or the one picture failed): that is not charged for.
const allFailed = (b) => !!(b && b.data && Array.isArray(b.data.creatives) && b.data.creatives.every((c) => c && c.status === 'failed'));
const oneFailed = (b) => !!(b && b.data && b.data.creative && b.data.creative.status === 'failed');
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
  creditGate('creative_generate', { failedWhen: allFailed }), controller.generate
);

router.post('/:organizationId/creatives/:creativeId/regenerate', requireFeature('creative_studio'), aiRateLimiter, creditGate('creative_regenerate', { failedWhen: oneFailed }), controller.regenerate);
router.post('/:organizationId/creatives/:creativeId/revise', requireFeature('creative_studio'),
  aiRateLimiter,
  validate(reviseCreativeSchema),
  creditGate('creative_revise', { failedWhen: oneFailed }), controller.revise
);
router.patch('/:organizationId/creatives/:creativeId/reviewed', requireFeature('creative_studio'), controller.markReviewed);
router.get('/:organizationId/creatives/:creativeId/download', requireFeature('creative_studio'), controller.download);
router.delete('/:organizationId/creatives/:creativeId', requireFeature('creative_studio'), controller.remove);

module.exports = router;
