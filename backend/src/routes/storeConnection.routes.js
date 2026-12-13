const express = require('express');
const controller = require('../controllers/storeConnection.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { webhookRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { connectQuerySchema, sendingSchema, googleSendingSchema, googleSetupSchema, metaSetupSchema } = require('../validators/storeConnection.validator');

// Public: signed by the store (webhook, with the raw body kept - see app.js) or carrying our own signed one-use state (callback).
const publicRouter = express.Router();
publicRouter.post('/stores/webhooks/:provider', webhookRateLimiter, controller.webhook);
publicRouter.get('/stores/callback/:provider', controller.callback);

const inBusiness = express.Router();
inBusiness.use(authenticate);
inBusiness.get('/:organizationId/stores', requireFeature('meta_ads'), controller.list);
inBusiness.get('/:organizationId/stores/connect-url', requireFeature('meta_ads'), validate(connectQuerySchema, 'query'), controller.connectUrl);
inBusiness.get('/:organizationId/stores/privacy-requests', requireFeature('meta_ads'), controller.privacyList);
inBusiness.get('/:organizationId/stores/privacy-requests/:requestId/data', requireFeature('meta_ads'), controller.privacyDownload);
inBusiness.patch('/:organizationId/stores/:connectionId/sending', requireFeature('meta_ads'), validate(sendingSchema), controller.setSending);
inBusiness.post('/:organizationId/stores/:connectionId/meta-setup', requireFeature('meta_ads'), validate(metaSetupSchema), controller.setupMeta);
inBusiness.patch('/:organizationId/stores/:connectionId/google-sending', requireFeature('google_ads'), validate(googleSendingSchema), controller.setGoogleSending);
inBusiness.post('/:organizationId/stores/:connectionId/google-setup', requireFeature('google_ads'), validate(googleSetupSchema), controller.setupGoogle);
inBusiness.delete('/:organizationId/stores/:connectionId', requireFeature('meta_ads'), controller.disconnect);

module.exports = { publicRouter, inBusiness };
