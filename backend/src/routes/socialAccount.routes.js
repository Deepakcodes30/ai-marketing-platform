const express = require('express');
const controller = require('../controllers/socialAccount.controller');
const authenticate = require('../middlewares/authenticate.middleware');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/social-accounts', controller.list);
router.get('/:organizationId/social-accounts/connect-url', controller.getConnectUrl);
router.post('/:organizationId/social-accounts/capture-snapshots', controller.captureSnapshots);
router.patch('/:organizationId/social-accounts/:accountId/pause', controller.pause);
router.patch('/:organizationId/social-accounts/:accountId/resume', controller.resume);
router.delete('/:organizationId/social-accounts/:accountId', controller.remove);

module.exports = router;
