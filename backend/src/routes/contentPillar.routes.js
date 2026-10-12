const express = require('express');
const controller = require('../controllers/contentPillar.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const {
  createPillarSchema,
  updatePillarSchema,
  bulkCreatePillarsSchema,
} = require('../validators/contentPillar.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/content-pillars', requireFeature('content_pillars'), controller.list);
router.post('/:organizationId/content-pillars', requireFeature('content_pillars'), validate(createPillarSchema), controller.create);

router.post('/:organizationId/content-pillars/generate', requireFeature('content_pillars'), aiRateLimiter, creditGate('pillar_generate'), controller.generate);
router.post('/:organizationId/content-pillars/bulk-create', requireFeature('content_pillars'),
  validate(bulkCreatePillarsSchema),
  controller.bulkCreate
);

router.get('/:organizationId/content-pillars/:pillarId', requireFeature('content_pillars'), controller.getOne);
router.patch('/:organizationId/content-pillars/:pillarId', requireFeature('content_pillars'), validate(updatePillarSchema), controller.update);
router.delete('/:organizationId/content-pillars/:pillarId', requireFeature('content_pillars'), controller.remove);

module.exports = router;
