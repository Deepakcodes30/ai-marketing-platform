// Admin panel API, under /api/v1/admin. See config/adminRoles.js for who may do what.
const express = require('express');
const controller = require('../controllers/admin.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { requireAdmin } = require('../middlewares/requireAdmin.middleware');
const { adminPasswordRateLimiter, adminLinkRateLimiter } = require('../middlewares/rateLimiter.middleware');
const v = require('../validators/admin.validator');

const router = express.Router();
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

// The audit log can be read. There is no route that changes it.
const auditQuery = (req, res, next) => {
  const { error, value } = v.auditQuerySchema.validate(req.query);
  if (error) return res.status(422).json({ success: false, data: null, error: { code: 'VALIDATION_ERROR', message: error.message }, meta: null });
  req.adminQuery = value;
  return next();
};
router.get('/audit-log', requireAdmin('audit.view'), auditQuery, controller.audit);

module.exports = router;
