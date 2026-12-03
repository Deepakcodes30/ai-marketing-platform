const express = require('express');
const controller = require('../controllers/socialAccount.controller');

const router = express.Router();

// No authenticate middleware here by design - The provider redirects the user's
// browser to this URL directly with no way to attach our Authorization
// header. Protected instead by the HMAC-signed, time-limited state
// parameter generated in buildAuthUrl().
// One address per connection type: /social-accounts/callback/meta, /social-accounts/callback/instagram, ...
router.get('/social-accounts/callback/:provider', controller.callback);

module.exports = router;
