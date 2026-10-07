const express = require('express');
const controller = require('../controllers/experiment.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { createExperimentSchema, listQuerySchema } = require('../validators/experiment.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

// Controlled tests: a hypothesis, variants, one deciding metric, and the evidence needed before a winner may be called.
router.get('/:organizationId/experiments', validate(listQuerySchema, 'query'), controller.list);
router.get('/:organizationId/experiments/suggestions', controller.suggestions);
router.post('/:organizationId/experiments', validate(createExperimentSchema), controller.create);
router.get('/:organizationId/experiments/:experimentId', controller.get);
router.post('/:organizationId/experiments/:experimentId/start', controller.start);
router.post('/:organizationId/experiments/:experimentId/stop', controller.stop);
router.post('/:organizationId/experiments/:experimentId/evaluate', controller.evaluate);

module.exports = router;
