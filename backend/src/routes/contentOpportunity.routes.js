const express = require('express');
const controller = require('../controllers/contentOpportunity.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { generateOpportunitiesSchema, updateOpportunityStatusSchema, listOpportunitiesQuerySchema } = require('../validators/contentOpportunity.validator');

const router = express.Router();
router.use(authenticate); // every route below this line is a protected route

const feature = requireFeature('content_strategy');

router.get('/:organizationId/content-opportunities', feature, validate(listOpportunitiesQuerySchema, 'query'), controller.list);
router.post('/:organizationId/content-opportunities/generate', feature, aiRateLimiter, validate(generateOpportunitiesSchema), creditGate('opportunity_generate'), controller.generate);
router.get('/:organizationId/content-opportunities/:opportunityId', feature, controller.getOne);
router.patch('/:organizationId/content-opportunities/:opportunityId/status', feature, validate(updateOpportunityStatusSchema), controller.updateStatus);
router.delete('/:organizationId/content-opportunities/:opportunityId', feature, controller.remove);

module.exports = router;
