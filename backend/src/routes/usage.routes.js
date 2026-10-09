const express = require('express');
const controller = require('../controllers/usage.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { recordUsageSchema } = require('../validators/usage.validator');

const router = express.Router();

router.use(authenticate);

// Deliberately not behind a plan feature: observing use must not depend on what a workspace pays for.
router.post('/:organizationId/usage-events', validate(recordUsageSchema), controller.record);
router.get('/:organizationId/usage-summary', controller.summary);

module.exports = router;
