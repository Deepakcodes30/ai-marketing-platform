const express = require('express');
const controller = require('../controllers/metaAds.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/meta-ads/connect-url', requireFeature('meta_ads'), controller.getConnectUrl);
router.get('/:organizationId/meta-ads/ad-accounts', requireFeature('meta_ads'), controller.list);
router.delete('/:organizationId/meta-ads/ad-accounts/:adAccountId', requireFeature('meta_ads'), controller.disconnect);
router.get('/:organizationId/meta-ads/ad-accounts/:adAccountId/pixels', requireFeature('meta_ads'), controller.listPixels);
router.patch('/:organizationId/meta-ads/ad-accounts/:adAccountId/primary-pixel', requireFeature('meta_ads'), controller.setPrimaryPixel);
router.post('/:organizationId/meta-ads/sync-now', requireFeature('meta_ads'), controller.syncNow);
router.get('/:organizationId/meta-ads/campaigns', requireFeature('meta_ads'), controller.listCampaigns);
router.get('/:organizationId/meta-ads/campaigns/:campaignId', requireFeature('meta_ads'), controller.getCampaign);
router.get('/:organizationId/meta-ads/campaigns/:campaignId/monitoring', requireFeature('meta_ads'), controller.getCampaignMonitoring);
router.get('/:organizationId/meta-ads/audiences', requireFeature('meta_ads'), controller.listAudiences);
router.get('/:organizationId/meta-ads/dashboard', requireFeature('meta_ads'), controller.getDashboard);
router.get('/:organizationId/meta-ads/spend-trend', requireFeature('meta_ads'), controller.getSpendTrend);

module.exports = router;
