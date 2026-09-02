const express = require('express');
const controller = require('../controllers/metaAds.controller');

const router = express.Router();

// No authenticate middleware here by design - Meta redirects the user's
// browser to this URL directly with no way to attach our Authorization
// header. Protected instead by the HMAC-signed, time-limited state
// parameter generated in buildAuthUrl().
router.get('/meta-ads/callback', controller.callback);

module.exports = router;
