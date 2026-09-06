const express = require('express');
const controller = require('../controllers/googleAds.controller');

const router = express.Router();

// No authenticate middleware here by design - Google redirects the
// user's browser to this URL directly with no way to attach our
// Authorization header. Protected instead by the same HMAC-signed,
// time-limited state parameter used for Meta's callback.
router.get('/google-ads/callback', controller.callback);

module.exports = router;
