// Suspension. A suspended person cannot sign in or use any session; a suspended business cannot be opened by its members, and nothing is done for it in
// the background: no publishing, no syncing, no automatic changes to its ads, no AI calls. Nothing is deleted, and it continues when it is restored.
//
// Where it is enforced (a new way in, or a new background job, needs one of these):
//   people      authenticate, sign-in, session refresh, and the connection callbacks (oauthState)
//   businesses  authenticate (any address that names the business), assertMembership, signed private files, publishing, the paid-provider guard, and every job
//               that works through businesses (`activeOnly`)
// The status is read from the database every time, so it applies to the next request, and to work already under way at its next step.
// Still done for a suspended business, on purpose: settling payments already made, returning or keeping credits for work already started, the connection
// renewals that keep its logins alive, and erasing shopper data when a store asks.
const { Op } = require('sequelize');
const { User, Organization } = require('../models');
const AppError = require('../errors/AppError');

const SUSPENDED = 'suspended';
const MISSED_WHILE_SUSPENDED = 'This business was suspended when it was due.'; // on a post that goes back to drafts at restore
const personError = () => new AppError('This account is suspended. Please contact support.', 403, 'ACCOUNT_SUSPENDED');
const businessError = () => new AppError('This business is suspended. Please contact support.', 403, 'BUSINESS_SUSPENDED');

const isBusinessSuspended = async (organizationId) => {
  const id = Number(organizationId);
  if (!Number.isInteger(id) || id <= 0) return false;
  const org = await Organization.findByPk(id, { attributes: ['id', 'status'] });
  return !!org && org.status === SUSPENDED;
};
const assertBusinessActive = async (organizationId) => { if (await isBusinessSuspended(organizationId)) throw businessError(); };

const assertPersonActive = async (userId) => {
  const user = await User.findByPk(Number(userId), { attributes: ['id', 'status'] });
  if (user && user.status === SUSPENDED) throw personError();
};

// For a query over many businesses' rows: a `where` fragment that leaves the suspended ones out. In the query, not after it, so a limit is never used up by them.
const suspendedBusinessIds = async () => (await Organization.findAll({ where: { status: SUSPENDED }, attributes: ['id'], raw: true })).map((o) => o.id);
const activeOnly = async (column = 'organizationId') => {
  const ids = await suspendedBusinessIds();
  return ids.length ? { [column]: { [Op.notIn]: ids } } : {};
};

module.exports = { SUSPENDED, MISSED_WHILE_SUSPENDED, personError, businessError, isBusinessSuspended, assertBusinessActive, assertPersonActive, suspendedBusinessIds, activeOnly };
