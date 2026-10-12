const express = require('express');
const businessBrainController = require('../controllers/businessBrain.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { askQuestionSchema, compareQuerySchema } = require('../validators/businessBrain.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/business-brain/context', requireFeature('business_brain'), businessBrainController.getContext);
router.get('/:organizationId/business-brain/versions', requireFeature('business_brain'), businessBrainController.listVersions);
router.get('/:organizationId/business-brain/versions/compare', requireFeature('business_brain'), validate(compareQuerySchema, 'query'), businessBrainController.compareVersions);
router.get('/:organizationId/business-brain/versions/:version', requireFeature('business_brain'), businessBrainController.getVersion);
router.get('/:organizationId/business-brain/answers', requireFeature('business_brain'), businessBrainController.getAnswers);
router.post('/:organizationId/business-brain/answers/:questionKey/generate', requireFeature('business_brain'),
  aiRateLimiter,
  creditGate('brain_answer'), businessBrainController.generateStandardAnswer
);
router.post('/:organizationId/business-brain/ask', requireFeature('business_brain'),
  aiRateLimiter,
  validate(askQuestionSchema),
  creditGate('brain_ask'), businessBrainController.ask
);

module.exports = router;
