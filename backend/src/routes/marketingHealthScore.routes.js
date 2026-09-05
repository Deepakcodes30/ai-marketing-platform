const express = require('express');
const controller = require('../controllers/marketingHealthScore.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/health-scores', requireFeature('marketing_health_score'), controller.list);
router.post('/:organizationId/health-scores/calculate', requireFeature('marketing_health_score'), controller.calculate);

module.exports = router;
