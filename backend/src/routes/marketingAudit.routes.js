const express = require('express');
const controller = require('../controllers/marketingAudit.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.post('/:organizationId/marketing-audit/generate', requireFeature('marketing_audit'), aiRateLimiter, controller.generate);
router.get('/:organizationId/marketing-audit/reports', requireFeature('marketing_audit'), controller.list);

module.exports = router;
