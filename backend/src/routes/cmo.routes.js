const express = require('express');
const controller = require('../controllers/cmo.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

// The AI CMO: what matters next across strategy, creative, media and experiments. It recommends; it never executes.
router.get('/:organizationId/cmo/plan', controller.plan);
router.post('/:organizationId/cmo/plan/refresh', creditGate('cmo_refresh'), controller.refresh);
router.get('/:organizationId/cmo/plans', controller.history);

module.exports = router;
