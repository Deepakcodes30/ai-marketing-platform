const express = require('express');
const controller = require('../controllers/credit.controller');
const authenticate = require('../middlewares/authenticate.middleware');

const router = express.Router();

router.use(authenticate);

// Deliberately not behind a plan feature: seeing your own balance must never depend on the plan.
router.get('/:organizationId/credits', controller.balance);
router.get('/:organizationId/credits/transactions', controller.transactions);
router.get('/:organizationId/credits/prices', controller.prices);

module.exports = router;
