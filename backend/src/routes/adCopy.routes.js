const express = require('express');
const controller = require('../controllers/adCopy.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const {
  createAdCopySchema,
  updateAdCopySchema,
  generateAdCopySchema,
  bulkCreateAdCopySchema,
  generateVariantSetSchema,
} = require('../validators/adCopy.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/ad-copies', requireFeature('ad_copy'), controller.list);
router.post('/:organizationId/ad-copies', requireFeature('ad_copy'), validate(createAdCopySchema), controller.create);

router.post('/:organizationId/ad-copies/generate', requireFeature('ad_copy'),
  aiRateLimiter,
  validate(generateAdCopySchema),
  creditGate('ad_copy_generate'), controller.generate
);
router.post(
  '/:organizationId/ad-copies/generate-variant-set',
  requireFeature('ad_copy'),
  aiRateLimiter,
  validate(generateVariantSetSchema),
  creditGate('ad_copy_variants'), controller.generateVariants
);
router.post('/:organizationId/ad-copies/bulk-create', requireFeature('ad_copy'), validate(bulkCreateAdCopySchema), controller.bulkCreate);

router.patch('/:organizationId/ad-copies/:adCopyId', requireFeature('ad_copy'), validate(updateAdCopySchema), controller.update);
router.delete('/:organizationId/ad-copies/:adCopyId', requireFeature('ad_copy'), controller.remove);

module.exports = router;
