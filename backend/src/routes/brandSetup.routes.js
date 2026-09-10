const express = require('express');
const controller = require('../controllers/brandSetup.controller');
const authenticate = require('../middlewares/authenticate.middleware');

const router = express.Router();

router.use(authenticate);

router.get('/:organizationId/brand-setup', controller.getStatus);

module.exports = router;
