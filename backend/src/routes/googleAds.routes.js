const express = require('express');
const controller = require('../controllers/googleAds.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/google-ads/connect-url', requireFeature('google_ads'), controller.getConnectUrl);
router.get('/:organizationId/google-ads/ad-accounts', requireFeature('google_ads'), controller.list);
router.delete('/:organizationId/google-ads/ad-accounts/:adAccountId', requireFeature('google_ads'), controller.disconnect);
router.post('/:organizationId/google-ads/sync-now', requireFeature('google_ads'), controller.syncNow);
router.get('/:organizationId/google-ads/dashboard', requireFeature('google_ads'), controller.getDashboard);
router.get('/:organizationId/google-ads/spend-trend', requireFeature('google_ads'), controller.getSpendTrend);
router.get('/:organizationId/google-ads/campaigns', requireFeature('google_ads'), controller.listCampaigns);
router.get('/:organizationId/google-ads/campaigns/:campaignId/ad-groups', requireFeature('google_ads'), controller.listCampaignAdGroups);

module.exports = router;
