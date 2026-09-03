const express = require('express');
const controller = require('../controllers/creativeDna.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/creative-dna', requireFeature('creative_dna'), controller.list);
router.post('/:organizationId/creative-dna/generate', requireFeature('creative_dna'), aiRateLimiter, controller.generate);

module.exports = router;
