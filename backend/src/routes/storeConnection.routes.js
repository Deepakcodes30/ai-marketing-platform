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
// Who may do what with a store, and why:
//   - seeing the stores, the shoppers' privacy requests, and DISCONNECTING need no ad feature: a business that owns a connected store must always be able to see it, answer a
//     shopper's data request, and cut it off, whatever happens to its plan. The service still checks membership and role.
//   - connecting a store is open to a plan with either ad feature (the store serves Meta and Google reporting).
//   - each platform's own settings need that platform's feature.
const anyAds = requireFeature.any(['meta_ads', 'google_ads']);
inBusiness.get('/:organizationId/stores', controller.list);
inBusiness.get('/:organizationId/stores/connect-url', anyAds, validate(connectQuerySchema, 'query'), controller.connectUrl);
inBusiness.get('/:organizationId/stores/privacy-requests', controller.privacyList);
inBusiness.get('/:organizationId/stores/privacy-requests/:requestId/data', controller.privacyDownload);
inBusiness.patch('/:organizationId/stores/:connectionId/sending', requireFeature('meta_ads'), validate(sendingSchema), controller.setSending);
inBusiness.post('/:organizationId/stores/:connectionId/meta-setup', requireFeature('meta_ads'), validate(metaSetupSchema), controller.setupMeta);
inBusiness.patch('/:organizationId/stores/:connectionId/google-sending', requireFeature('google_ads'), validate(googleSendingSchema), controller.setGoogleSending);
inBusiness.post('/:organizationId/stores/:connectionId/google-setup', requireFeature('google_ads'), validate(googleSetupSchema), controller.setupGoogle);
inBusiness.delete('/:organizationId/stores/:connectionId', controller.disconnect);

module.exports = { publicRouter, inBusiness };
