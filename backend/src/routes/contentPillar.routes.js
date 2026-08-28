const express = require('express');
const controller = require('../controllers/contentPillar.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const {
  createPillarSchema,
  updatePillarSchema,
  bulkCreatePillarsSchema,
} = require('../validators/contentPillar.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/content-pillars', controller.list);
router.post('/:organizationId/content-pillars', validate(createPillarSchema), controller.create);

router.post('/:organizationId/content-pillars/generate', aiRateLimiter, controller.generate);
router.post(
  '/:organizationId/content-pillars/bulk-create',
  validate(bulkCreatePillarsSchema),
  controller.bulkCreate
);

router.get('/:organizationId/content-pillars/:pillarId', controller.getOne);
router.patch('/:organizationId/content-pillars/:pillarId', validate(updatePillarSchema), controller.update);
router.delete('/:organizationId/content-pillars/:pillarId', controller.remove);

module.exports = router;
