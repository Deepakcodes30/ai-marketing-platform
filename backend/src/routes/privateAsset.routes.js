const express = require('express');
const controller = require('../controllers/privateAsset.controller');

const router = express.Router();

router.get('/:organizationId/private-assets/:key', controller.serve);

module.exports = router;
