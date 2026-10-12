const express = require('express');
const controller = require('../controllers/creativeTesting.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { generateMatrixSchema, addSelectedSchema } = require('../validators/creativeTesting.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.post(
  '/:organizationId/creative-testing/generate-matrix',
  requireFeature('ai_creative_testing'),
  aiRateLimiter,
  validate(generateMatrixSchema),
  creditGate('creative_test_matrix'), controller.generateMatrix
);
router.post(
  '/:organizationId/creative-testing/add-selected',
  requireFeature('ai_creative_testing'),
  validate(addSelectedSchema),
  controller.addSelected
);

module.exports = router;
