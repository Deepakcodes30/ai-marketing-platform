const express = require('express');
const controller = require('../controllers/creativeDna.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/creative-dna', requireFeature('creative_dna'), controller.list);
router.post('/:organizationId/creative-dna/generate', requireFeature('creative_dna'), aiRateLimiter, creditGate('creative_dna'), controller.generate);

module.exports = router;
