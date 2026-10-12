const express = require('express');
const controller = require('../controllers/weeklyReport.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/weekly-reports', requireFeature('ai_weekly_report'), controller.list);
router.post('/:organizationId/weekly-reports/generate', requireFeature('ai_weekly_report'), aiRateLimiter, creditGate('weekly_report'), controller.generate);

module.exports = router;
