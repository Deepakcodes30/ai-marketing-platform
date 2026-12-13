// What a plan allows, and the one place that says no. The limits live on the plan (plans.limits: seats, adAccounts, workspaces, productImport).
//
//   - A limit applies only to a business whose billing mode is `enforce` (the same switch that makes credits real). Off or shadow: nothing changes for it.
//   - A plan that does not state a limit (no plan, an older plan, a limit left out) does not limit that thing.
//   - The counting and the creating happen under the business's billing lock (or, for workspaces, the person's own row), so two people acting at the same moment cannot both take
//     the last place.
const { Op } = require('sequelize');
const { sequelize, User, Organization, OrganizationMember, OrganizationInvitation, MetaAdAccount, GoogleAdAccount } = require('../models');
const credits = require('./credit.service');
const AppError = require('../errors/AppError');

const WORDS = {
  seats: ['team member', 'team members'],
  adAccounts: ['ad account', 'ad accounts'],
  workspaces: ['workspace', 'workspaces'],
};

// The number the business's plan allows for `key`, or null when it is not limited (not enforced, no plan, or the plan says nothing).
const limitOf = async (organizationId, key) => {
  if ((await credits.getMode(organizationId)) !== 'enforce') return null;
  const plan = await credits.planOf(organizationId);
  const n = plan && plan.limits ? Number(plan.limits[key]) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
};

const limitError = (key, limit, planName) => {
  const [one, many] = WORDS[key] || [key, key];
  return new AppError(`Your plan${planName ? ` (${planName})` : ''} allows ${limit} ${limit === 1 ? one : many}, and you are at that number. Remove one, or upgrade your plan, to add another.`, 403, 'PLAN_LIMIT_REACHED', { limit: key, allowed: limit });
};

// ---- seats: the people in a business (an invitation that is waiting holds a seat when it is sent, and is checked again when it is accepted) -----------------------------------
const seatsUsed = async (organizationId, { includePending = false, exceptEmail = null } = {}) => {
  const members = await OrganizationMember.count({ where: { organizationId } });
  if (!includePending) return members;
  const pending = await OrganizationInvitation.count({ where: { organizationId, status: 'pending', expiresAt: { [Op.gt]: new Date() }, ...(exceptEmail ? { email: { [Op.ne]: exceptEmail } } : {}) } });
  return members + pending;
};

// Runs `create` only if there is a seat. `create` does the actual insert (so the check and the insert happen under one lock).
const withSeat = async (organizationId, { includePending, exceptEmail } = {}, create) => credits.withLock(organizationId, async () => {
  const limit = await limitOf(organizationId, 'seats');
  if (limit !== null && (await seatsUsed(organizationId, { includePending, exceptEmail })) >= limit) throw limitError('seats', limit, (await credits.planOf(organizationId))?.name);
  return create();
});

// ---- ad accounts: Meta and Google together ------------------------------------------------------------------------------------------------------------------------------
const adAccountsUsed = async (organizationId) => (await MetaAdAccount.count({ where: { organizationId, status: 'connected' } })) + (await GoogleAdAccount.count({ where: { organizationId, status: 'connected' } }));

// Connects as many of `candidates` as the plan has room for, in order. `consumes(c)` says whether connecting c takes a new place (a refresh of one that is already connected does
// not); `connect(c)` does it. Returns { connected: [...results], skipped: n, limit }.
const connectWithinLimit = async (organizationId, candidates, { consumes, connect }) => credits.withLock(organizationId, async () => {
  const limit = await limitOf(organizationId, 'adAccounts');
  let used = limit === null ? 0 : await adAccountsUsed(organizationId);
  const connected = []; let skipped = 0;
  for (const c of candidates) {
    const takes = await consumes(c);
    if (takes && limit !== null && used >= limit) { skipped += 1; continue; }
    connected.push(await connect(c));
    if (takes) used += 1;
  }
  if (skipped && !connected.length) throw limitError('adAccounts', limit, (await credits.planOf(organizationId))?.name);
  return { connected, skipped, limit };
});
const adAccountNotice = (skipped, limit) => (skipped ? `${skipped} more ad account${skipped === 1 ? ' was' : 's were'} not connected: your plan allows ${limit}. Disconnect one, or upgrade your plan, to add more.` : null);

// ---- workspaces: how many businesses one person may own ---------------------------------------------------------------------------------------------------------------
// The allowance is the largest one among the plans of the businesses the person already owns (that are enforced). A person who owns none may always make their first.
const assertCanCreateWorkspace = async (userId, transaction) => {
  await User.findByPk(userId, { attributes: ['id'], transaction, lock: transaction.LOCK.UPDATE }); // one person's creations happen one at a time
  const owned = await OrganizationMember.findAll({ where: { userId, role: 'owner' }, attributes: ['organizationId'], transaction });
  if (!owned.length) return;
  let allowed = null; let planName = null;
  for (const m of owned) {
    const limit = await limitOf(m.organizationId, 'workspaces');
    if (limit !== null && (allowed === null || limit > allowed)) { allowed = limit; planName = (await credits.planOf(m.organizationId))?.name; }
  }
  if (allowed !== null && owned.length >= allowed) throw limitError('workspaces', allowed, planName);
};

// ---- product import: how many products one website import may read -------------------------------------------------------------------------------------------------
const productImportLimit = async (organizationId, fallback) => {
  const n = await limitOf(organizationId, 'productImport');
  return n === null ? fallback : n;
};

module.exports = { limitOf, limitError, withSeat, seatsUsed, connectWithinLimit, adAccountNotice, adAccountsUsed, assertCanCreateWorkspace, productImportLimit };
