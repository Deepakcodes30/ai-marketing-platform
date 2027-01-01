// Admin panel API, under /api/v1/admin. See config/adminRoles.js for who may do what.
const express = require('express');
const controller = require('../controllers/admin.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { requireAdmin } = require('../middlewares/requireAdmin.middleware');
const { adminPasswordRateLimiter, adminLinkRateLimiter } = require('../middlewares/rateLimiter.middleware');
const v = require('../validators/admin.validator');

const router = express.Router();
// Nothing from the Admin panel is kept by a browser or anything in between, refusals and errors included.
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
const id = validate(v.idSchema, 'params');

// An invitation link is opened before sign-in. The token travels in the body, so it never appears in an access log.
router.post('/invitations/preview', adminLinkRateLimiter, validate(v.tokenSchema), controller.invitationPreview);

router.use(authenticate);
router.get('/me', controller.me);
router.post('/invitations/accept', adminPasswordRateLimiter, validate(v.tokenSchema), controller.invitationAccept);

// Opening an admin session (these check the password and membership themselves).
router.post('/mfa/setup', adminPasswordRateLimiter, validate(v.passwordSchema), controller.mfaSetup);
router.post('/mfa/enable', adminPasswordRateLimiter, validate(v.enableMfaSchema), controller.mfaEnable);
router.post('/session', adminPasswordRateLimiter, validate(v.signInSchema), controller.signIn);
router.delete('/session', requireAdmin(), controller.signOut);

// Managing administrators: Super Admin only, and each change asks for the password again and a reason.
router.get('/members', requireAdmin('admins.manage'), controller.members);
router.post('/invitations', requireAdmin('admins.manage'), adminPasswordRateLimiter, validate(v.inviteSchema), controller.invite);
router.post('/invitations/:id/revoke', requireAdmin('admins.manage'), adminPasswordRateLimiter, id, validate(v.confirmSchema), controller.revokeInvitation);
router.patch('/members/:id', requireAdmin('admins.manage'), adminPasswordRateLimiter, id, validate(v.updateMemberSchema), controller.updateMember);
router.post('/members/:id/reset-mfa', requireAdmin('admins.manage'), adminPasswordRateLimiter, id, validate(v.confirmSchema), controller.resetMfa);

// Subscription & Pricing. Publishing and cancelling ask for the password again and a reason.
router.get('/pricing/plans', requireAdmin('pricing.view'), controller.plans);
router.get('/pricing/plans/:id/history', requireAdmin('pricing.view'), id, controller.planHistory);
router.post('/pricing/plans/:id/preview', requireAdmin('pricing.publish'), id, validate(v.planPreviewSchema), controller.planPreview);
router.post('/pricing/plans/:id/publish', requireAdmin('pricing.publish'), adminPasswordRateLimiter, id, validate(v.planPublishSchema), controller.planPublish);
router.post('/pricing/versions/:id/cancel', requireAdmin('pricing.publish'), adminPasswordRateLimiter, id, validate(v.confirmSchema), controller.planVersionCancel);

// Credit Management: action costs, packs and rules (publishing them asks for the password and a reason), and one business's credits.
const key = validate(v.actionKeySchema, 'params');
const publishers = [requireAdmin('pricing.publish'), adminPasswordRateLimiter];
router.get('/credits/catalog', requireAdmin('credits.view'), controller.creditCatalog);
router.get('/credits/actions/:key/history', requireAdmin('credits.view'), key, controller.actionHistory);
router.post('/credits/actions/:key/preview', requireAdmin('pricing.publish'), key, validate(v.actionPreviewSchema), controller.actionPreview);
router.post('/credits/actions/:key/publish', ...publishers, key, validate(v.actionPublishSchema), controller.actionPublish);
router.post('/credits/packs', ...publishers, validate(v.newPackSchema), controller.packCreate);
router.get('/credits/packs/:id/history', requireAdmin('credits.view'), id, controller.packHistory);
router.post('/credits/packs/:id/preview', requireAdmin('pricing.publish'), id, validate(v.packPreviewSchema), controller.packPreview);
router.post('/credits/packs/:id/publish', ...publishers, id, validate(v.packPublishSchema), controller.packPublish);
router.get('/credits/rules/history', requireAdmin('credits.view'), controller.rulesHistory);
router.post('/credits/rules/preview', requireAdmin('pricing.publish'), validate(v.rulesPreviewSchema), controller.rulesPreview);
router.post('/credits/rules/publish', ...publishers, validate(v.rulesPublishSchema), controller.rulesPublish);
router.post('/credits/versions/:kind/:id/cancel', ...publishers, validate(v.creditVersionSchema, 'params'), validate(v.confirmSchema), controller.creditVersionCancel);
router.get('/credits/businesses', requireAdmin('credits.view'), controller.businesses);
router.get('/credits/businesses/:id', requireAdmin('credits.view'), id, controller.business);
router.post('/credits/businesses/:id/adjust', requireAdmin('credits.adjust'), adminPasswordRateLimiter, id, validate(v.adjustSchema), controller.adjustCredits);
router.get('/credits/check', requireAdmin('credits.view'), controller.creditCheck);

// AI Provider & Cost: our own cost accounting. Saving prices, rates or invoices and recalculating ask for the password and a reason.
const costManagers = [requireAdmin('providers.manage'), adminPasswordRateLimiter];
const monthQuery = validate(v.monthQuerySchema, 'query');
router.get('/providers/overview', requireAdmin('providers.view'), monthQuery, controller.costOverview);
router.get('/providers/actions', requireAdmin('providers.view'), monthQuery, controller.costActions);
router.get('/providers/prices', requireAdmin('providers.view'), controller.providerPrices);
router.post('/providers/rates', ...costManagers, validate(v.rateSchema), controller.ratePublish);
router.post('/providers/fx', ...costManagers, validate(v.fxSchema), controller.fxPublish);
router.post('/providers/versions/:kind/:id/withdraw', ...costManagers, validate(v.costVersionSchema, 'params'), validate(v.confirmSchema), controller.costVersionWithdraw);
router.post('/providers/recalculate/preview', requireAdmin('providers.manage'), validate(v.recalculatePreviewSchema), controller.recalculatePreview);
router.post('/providers/recalculate', ...costManagers, validate(v.recalculateSchema), controller.recalculate);
router.get('/providers/invoices', requireAdmin('providers.view'), controller.invoices);
router.post('/providers/invoices', ...costManagers, validate(v.invoiceSchema), controller.invoiceAdd);
router.post('/providers/invoices/:id/remove', ...costManagers, id, validate(v.confirmSchema), controller.invoiceRemove);

// Users & Businesses: looking them up, suspending and restoring them, and free access. Each change asks for the password and a reason.
const suspenders = [requireAdmin('accounts.suspend'), adminPasswordRateLimiter, id, validate(v.statusChangeSchema)];
// People are personal details through and through; a business is shown to every role that may see customers, without its people for a role that may not.
router.get('/customers/users', requireAdmin('customers.pii.view'), validate(v.customerListSchema, 'query'), controller.users);
router.get('/customers/users/:id', requireAdmin('customers.pii.view'), id, controller.user);
router.post('/customers/users/:id/suspend', ...suspenders, controller.userSuspend);
router.post('/customers/users/:id/restore', ...suspenders, controller.userRestore);
router.get('/customers/businesses', requireAdmin('customers.view'), validate(v.customerListSchema, 'query'), controller.customerBusinesses);
router.get('/customers/businesses/:id', requireAdmin('customers.view'), id, controller.customerBusiness);
router.post('/customers/businesses/:id/suspend', ...suspenders, controller.businessSuspend);
router.post('/customers/businesses/:id/restore', ...suspenders, controller.businessRestore);
router.post('/customers/businesses/:id/free-access', requireAdmin('access.complimentary'), adminPasswordRateLimiter, id, validate(v.freeAccessSchema), controller.freeAccessGive);
router.post('/customers/businesses/:id/free-access/end', requireAdmin('access.complimentary'), adminPasswordRateLimiter, id, validate(v.confirmSchema), controller.freeAccessEnd);

// Overview (each role gets the parts it may see) and the Checks page. Nothing here switches billing on.
router.get('/dashboard', requireAdmin(), controller.dashboard);
router.get('/checks', requireAdmin('system.check'), controller.checks);
router.post('/checks/confirm-prices', requireAdmin('pricing.publish'), adminPasswordRateLimiter, validate(v.confirmPricesSchema), controller.pricesConfirm);

// Transactions: reading only. Money and credits are changed by payments, refunds and the credit corrections above.
router.get('/transactions/payments', requireAdmin('transactions.view'), validate(v.paymentListSchema, 'query'), controller.payments);
router.get('/transactions/credits', requireAdmin('transactions.view'), validate(v.creditListSchema, 'query'), controller.creditMovements);

// The audit log can be read. There is no route that changes it.
const auditQuery = (req, res, next) => {
  const { error, value } = v.auditQuerySchema.validate(req.query);
  if (error) return res.status(422).json({ success: false, data: null, error: { code: 'VALIDATION_ERROR', message: error.message }, meta: null });
  req.adminQuery = value;
  return next();
};
router.get('/audit-log', requireAdmin('audit.view'), auditQuery, controller.audit);

module.exports = router;
