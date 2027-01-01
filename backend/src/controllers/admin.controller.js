const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const access = require('../services/admin/access.service');
const team = require('../services/admin/team.service');
const pricing = require('../services/admin/pricing.service');
const creditAdmin = require('../services/admin/credits.service');
const adjustments = require('../services/admin/adjustments.service');
const providerAdmin = require('../services/admin/providers.service');
const customers = require('../services/admin/customers.service');
const transactions = require('../services/admin/transactions.service');
const dashboard = require('../services/admin/dashboard.service');
const checks = require('../services/admin/checks.service');
const { contextOf } = require('../middlewares/requireAdmin.middleware');
const roles = require('../services/admin/roles.service');

const handler = (fn) => catchAsync(async (req, res) => success(res, await fn(req)));

module.exports = {
  me: handler(async (req) => ({ admin: await access.me(req.user) })),
  mfaSetup: handler((req) => access.startMfaSetup(req.user, req.body)),
  mfaEnable: handler((req) => access.enableMfa(req.user, req.body, contextOf(req))),
  signIn: handler((req) => access.signIn(req.user, req.body, contextOf(req))),
  signOut: handler(async (req) => { await access.signOut(req.admin.session); return { signedOut: true }; }),

  invitationPreview: handler(async (req) => ({ invitation: await team.preview(req.body.token) })),
  invitationAccept: handler((req) => team.accept(req.user, req.body.token, contextOf(req))),

  members: handler(async () => ({ members: await team.members(), invitations: await team.invitations(), roles: await roles.labels() })),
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

  creditCatalog: handler(() => creditAdmin.catalog()),
  actionHistory: handler((req) => creditAdmin.history('action', req.params.key)),
  actionPreview: handler((req) => creditAdmin.preview('action', req.params.key, req.body)),
  actionPublish: handler((req) => creditAdmin.publish(req.admin, 'action', req.params.key, req.body)),
  packCreate: handler((req) => creditAdmin.createPack(req.admin, req.body)),
  packHistory: handler((req) => creditAdmin.history('pack', req.params.id)),
  packPreview: handler((req) => creditAdmin.preview('pack', req.params.id, req.body)),
  packPublish: handler((req) => creditAdmin.publish(req.admin, 'pack', req.params.id, req.body)),
  rulesHistory: handler(() => creditAdmin.history('policy')),
  rulesPreview: handler((req) => creditAdmin.preview('policy', null, req.body)),
  rulesPublish: handler((req) => creditAdmin.publish(req.admin, 'policy', null, req.body)),
  creditVersionCancel: handler(async (req) => { await creditAdmin.cancel(req.admin, req.params.kind, Number(req.params.id), req.body); return { cancelled: true }; }),
  businesses: handler((req) => adjustments.search(req.admin, req.query.search)),
  business: handler((req) => adjustments.business(req.admin, Number(req.params.id))),
  adjustCredits: handler((req) => adjustments.adjust(req.admin, Number(req.params.id), req.body)),
  creditCheck: handler(() => adjustments.check()),

  users: handler((req) => customers.users(req.query)),
  user: handler((req) => customers.user(Number(req.params.id))),
  userSuspend: handler((req) => customers.setUserStatus(req.admin, Number(req.params.id), 'suspended', req.body)),
  userRestore: handler((req) => customers.setUserStatus(req.admin, Number(req.params.id), 'active', req.body)),
  customerBusinesses: handler((req) => customers.businesses(req.admin, req.query)),
  customerBusiness: handler((req) => customers.business(req.admin, Number(req.params.id))),
  businessSuspend: handler((req) => customers.setBusinessStatus(req.admin, Number(req.params.id), 'suspended', req.body)),
  businessRestore: handler((req) => customers.setBusinessStatus(req.admin, Number(req.params.id), 'active', req.body)),
  freeAccessGive: handler((req) => customers.giveFreeAccess(req.admin, Number(req.params.id), req.body)),
  freeAccessEnd: handler((req) => customers.endFreeAccess(req.admin, Number(req.params.id), req.body)),
  payments: handler((req) => transactions.payments(req.query)),
  creditMovements: handler((req) => transactions.creditMovements(req.admin, req.query)),

  dashboard: handler((req) => dashboard.dashboard(req.admin)),
  checks: handler(() => checks.all()),
  pricesConfirm: handler((req) => checks.confirmPrices(req.admin, req.body)),

  costOverview: handler(async (req) => ({ ...await providerAdmin.overview(req.query), invoiced: await providerAdmin.invoicedIn(req.query) })),
  costActions: handler((req) => providerAdmin.actions(req.query)),
  providerPrices: handler(() => providerAdmin.prices()),
  ratePublish: handler((req) => providerAdmin.publishRate(req.admin, req.body)),
  fxPublish: handler((req) => providerAdmin.publishFx(req.admin, req.body)),
  costVersionWithdraw: handler((req) => providerAdmin.withdraw(req.admin, req.params.kind, Number(req.params.id), req.body)),
  recalculatePreview: handler((req) => providerAdmin.previewRecalculate(req.body)),
  recalculate: handler((req) => providerAdmin.applyRecalculate(req.admin, req.body)),
  invoices: handler(() => providerAdmin.invoices()),
  invoiceAdd: handler((req) => providerAdmin.addInvoice(req.admin, req.body)),
  invoiceRemove: handler((req) => providerAdmin.removeInvoice(req.admin, Number(req.params.id), req.body)),
};
