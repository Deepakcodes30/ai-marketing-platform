const express = require('express');
const controller = require('../controllers/marketingAudit.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.post('/:organizationId/marketing-audit/generate', aiRateLimiter, controller.generate);
router.get('/:organizationId/marketing-audit/reports', controller.list);

module.exports = router;
