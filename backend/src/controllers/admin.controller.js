const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const access = require('../services/admin/access.service');
const team = require('../services/admin/team.service');
const pricing = require('../services/admin/pricing.service');
const { contextOf } = require('../middlewares/requireAdmin.middleware');
const { ROLES } = require('../config/adminRoles');

const handler = (fn) => catchAsync(async (req, res) => success(res, await fn(req)));

module.exports = {
  me: handler(async (req) => ({ admin: await access.me(req.user) })),
  mfaSetup: handler((req) => access.startMfaSetup(req.user, req.body)),
  mfaEnable: handler((req) => access.enableMfa(req.user, req.body, contextOf(req))),
  signIn: handler((req) => access.signIn(req.user, req.body, contextOf(req))),
  signOut: handler(async (req) => { await access.signOut(req.admin.session); return { signedOut: true }; }),

  invitationPreview: handler(async (req) => ({ invitation: await team.preview(req.body.token) })),
  invitationAccept: handler((req) => team.accept(req.user, req.body.token, contextOf(req))),

  members: handler(async () => ({ members: await team.members(), invitations: await team.invitations(), roles: ROLES })),
  invite: handler((req) => team.invite(req.admin, req.body)),
  revokeInvitation: handler(async (req) => { await team.revokeInvitation(req.admin, req.params.id, req.body); return { revoked: true }; }),
  updateMember: handler((req) => team.updateMember(req.admin, req.params.id, req.body)),
  resetMfa: handler(async (req) => { await team.resetMfa(req.admin, req.params.id, req.body); return { reset: true }; }),
  audit: handler((req) => team.auditEntries(req.adminQuery)),

  plans: handler(() => pricing.plans()),
  planHistory: handler((req) => pricing.history(Number(req.params.id))),
  planPreview: handler((req) => pricing.preview(Number(req.params.id), req.body)),
  planPublish: handler((req) => pricing.publish(req.admin, Number(req.params.id), req.body)),
  planVersionCancel: handler(async (req) => { await pricing.cancel(req.admin, Number(req.params.id), req.body); return { cancelled: true }; }),
};
