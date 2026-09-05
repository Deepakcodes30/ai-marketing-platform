const express = require('express');
const controller = require('../controllers/marketingDashboard.controller');
const authenticate = require('../middlewares/authenticate.middleware');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/marketing-dashboard', controller.getDashboard);

module.exports = router;
