const express = require('express');
const controller = require('../controllers/homeDashboard.controller');
const authenticate = require('../middlewares/authenticate.middleware');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/home-summary', controller.getSummary);
router.get('/:organizationId/setup-checklist', controller.getChecklist);

module.exports = router;
