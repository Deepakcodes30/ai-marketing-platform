const express = require('express');
const businessBrainController = require('../controllers/businessBrain.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { askQuestionSchema } = require('../validators/businessBrain.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/business-brain/context', businessBrainController.getContext);
router.get('/:organizationId/business-brain/answers', businessBrainController.getAnswers);
router.post(
  '/:organizationId/business-brain/answers/:questionKey/generate',
  aiRateLimiter,
  businessBrainController.generateStandardAnswer
);
router.post(
  '/:organizationId/business-brain/ask',
  aiRateLimiter,
  validate(askQuestionSchema),
  businessBrainController.ask
);

module.exports = router;
