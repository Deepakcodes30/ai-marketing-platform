const express = require('express');
const controller = require('../controllers/learning.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { ledgerQuerySchema, assessBodySchema, applicationsQuerySchema, retryProvenanceBodySchema } = require('../validators/learning.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

// The learning loop: what the business's real campaigns showed, what each new campaign was given, and whether it did better than the ones before it.
router.get('/:organizationId/learning/ledger', validate(ledgerQuerySchema, 'query'), controller.ledger);
router.post('/:organizationId/learning/refresh', controller.refresh);
router.post('/:organizationId/learning/assess', validate(assessBodySchema), controller.assessCampaigns);
router.get('/:organizationId/learning/scorecard', controller.scorecard);
router.get('/:organizationId/learning/applications', validate(applicationsQuerySchema, 'query'), controller.applications);
// Re-writes the record of which learnings a campaign was given, when the first attempt failed. Idempotent.
router.post('/:organizationId/learning/provenance/retry', validate(retryProvenanceBodySchema), controller.retryProvenance);

module.exports = router;
