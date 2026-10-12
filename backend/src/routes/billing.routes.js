const express = require('express');
const controller = require('../controllers/billing.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { profileSchema, checkoutSchema, confirmSchema } = require('../validators/billing.validator');

const { billingRateLimiter, webhookRateLimiter } = require('../middlewares/rateLimiter.middleware');

const router = express.Router();

// The provider calls this with no login; the signature over the raw body is checked inside. (Its body is parsed raw in app.js.)
router.post('/billing/webhooks/:provider', webhookRateLimiter, controller.webhook);

// Reading is open to every member; buying and billing details are for owners (the service checks).
router.get('/organizations/:organizationId/billing', authenticate, controller.overview);
router.put('/organizations/:organizationId/billing/profile', authenticate, validate(profileSchema), controller.saveProfile);
router.post('/organizations/:organizationId/billing/checkout', authenticate, billingRateLimiter, validate(checkoutSchema), controller.checkout);
router.post('/organizations/:organizationId/billing/confirm', authenticate, billingRateLimiter, validate(confirmSchema), controller.confirm);
router.get('/organizations/:organizationId/billing/invoices', authenticate, controller.invoices);
router.get('/organizations/:organizationId/billing/invoices/:invoiceId', authenticate, controller.invoice);
router.get('/organizations/:organizationId/billing/invoices/:invoiceId/html', authenticate, controller.invoiceHtml);
router.get('/organizations/:organizationId/billing/invoices/:invoiceId/pdf', authenticate, controller.invoicePdf);
router.get('/organizations/:organizationId/billing/credit-notes', authenticate, controller.creditNotes);
router.get('/organizations/:organizationId/billing/credit-notes/:creditNoteId/html', authenticate, controller.creditNoteHtml);
router.get('/organizations/:organizationId/billing/credit-notes/:creditNoteId/pdf', authenticate, controller.creditNotePdf);

module.exports = router;
