const express = require('express');
const controller = require('../controllers/socialAccount.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/social-accounts', requireFeature('social_accounts'), controller.list);
router.get('/:organizationId/social-accounts/providers', requireFeature('social_accounts'), controller.listProviders);
router.get('/:organizationId/social-accounts/connect-url', requireFeature('social_accounts'), controller.getConnectUrl);
router.post('/:organizationId/social-accounts/capture-snapshots', requireFeature('social_accounts'), controller.captureSnapshots);
router.patch('/:organizationId/social-accounts/:accountId/pause', requireFeature('social_accounts'), controller.pause);
router.patch('/:organizationId/social-accounts/:accountId/resume', requireFeature('social_accounts'), controller.resume);
router.delete('/:organizationId/social-accounts/:accountId', requireFeature('social_accounts'), controller.remove);

module.exports = router;
