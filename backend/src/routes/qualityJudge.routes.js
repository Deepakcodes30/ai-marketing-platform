const express = require('express');
const controller = require('../controllers/qualityJudge.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { judgeDraftSchema, listEvaluationsQuerySchema } = require('../validators/qualityJudge.validator');

const router = express.Router();
router.use(authenticate);

const feature = requireFeature('content_strategy');

router.get('/:organizationId/quality/rubric', feature, controller.rubric);
router.get('/:organizationId/quality/evaluations', feature, validate(listEvaluationsQuerySchema, 'query'), controller.list);
router.post('/:organizationId/quality/judge', feature, aiRateLimiter, validate(judgeDraftSchema), creditGate('quality_judge'), controller.judge);

module.exports = router;
