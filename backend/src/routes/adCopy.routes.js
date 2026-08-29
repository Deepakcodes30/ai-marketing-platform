const express = require('express');
const controller = require('../controllers/adCopy.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const {
  createAdCopySchema,
  updateAdCopySchema,
  generateAdCopySchema,
  bulkCreateAdCopySchema,
} = require('../validators/adCopy.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/ad-copies', controller.list);
router.post('/:organizationId/ad-copies', validate(createAdCopySchema), controller.create);

router.post(
  '/:organizationId/ad-copies/generate',
  aiRateLimiter,
  validate(generateAdCopySchema),
  controller.generate
);
router.post('/:organizationId/ad-copies/bulk-create', validate(bulkCreateAdCopySchema), controller.bulkCreate);

router.patch('/:organizationId/ad-copies/:adCopyId', validate(updateAdCopySchema), controller.update);
router.delete('/:organizationId/ad-copies/:adCopyId', controller.remove);

module.exports = router;
