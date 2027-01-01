// Users & Businesses: find a person or a business, see where it stands, suspend or restore it, and give free access. What a suspension stops is in
// accountStatus.service; this is only where it is decided and written down.
const { Op } = require('sequelize');
const m = require('../../models');
const AppError = require('../../errors/AppError');
const access = require('./access.service');
const { record } = require('./pricing.service');
const { like, ownersOf, modesOf } = require('./adjustments.service');
const credits = require('../credit.service');
const tokens = require('../token.service');
const { SUSPENDED, MISSED_WHILE_SUSPENDED } = require('../accountStatus.service');
const rolesOfPanel = require('./roles.service');

const seesPeople = (actor) => actor.access.can('customers.pii.view');

const PAGE = 25;
const number = (text) => (/^\d{1,9}$/.test(text) ? Number(text) : null);
const page = (rows, shape) => ({ items: rows.slice(0, PAGE).map(shape), nextBefore: rows.length > PAGE ? rows[PAGE - 1].id : null });
const count = (rows, key) => rows.reduce((map, r) => map.set(r[key], (map.get(r[key]) || 0) + 1), new Map());

// ---- people ------------------------------------------------------------------------------------------------------------------------------------------------
const PERSON = ['id', 'name', 'email', 'status', 'suspendedAt', 'isEmailVerified', 'lastLoginAt', 'createdAt'];
const adminRoles = async (userIds) => {
  const labels = await rolesOfPanel.labels();
  return new Map((await m.AdminMember.findAll({ where: { userId: userIds, status: 'active' }, attributes: ['userId', 'role'] })).map((a) => [a.userId, labels[a.role] || a.role]));
};
const person = (u, roles) => ({
  id: u.id, name: u.name, email: u.email, status: u.status, suspendedAt: u.suspendedAt, verified: u.isEmailVerified, lastLoginAt: u.lastLoginAt, createdAt: u.createdAt,
  administrator: roles.get(u.id) || null,
});

const users = async ({ search = '', status, before } = {}) => {
  const where = {};
  if (search) where[Op.or] = [{ name: { [Op.like]: like(search) } }, { email: { [Op.like]: like(search) } }, ...(number(search) ? [{ id: number(search) }] : [])];
  if (status) where.status = status;
  if (before) where.id = { [Op.lt]: before };
  const rows = await m.User.findAll({ where, attributes: PERSON, order: [['id', 'DESC']], limit: PAGE + 1 });
  const ids = rows.map((u) => u.id);
  const roles = await adminRoles(ids);
  const memberships = count(await m.OrganizationMember.findAll({ where: { userId: ids }, attributes: ['userId'], raw: true }), 'userId');
  return page(rows, (u) => ({ ...person(u, roles), businesses: memberships.get(u.id) || 0 }));
};

const historyOf = async (where) => (await m.AdminAuditLog.findAll({ where: { ...where, action: { [Op.like]: 'customers.%' } }, order: [['id', 'DESC']], limit: 20 }))
  .map((e) => ({ id: e.id, action: e.action, by: e.actorLabel, reason: e.reason, at: e.createdAt, previous: e.previousValue, next: e.newValue }));

// For a role that may not see personal details: what happened and when, without who or the free text (which can name people).
const withoutPeople = (list) => list.map((e) => ({ id: e.id, action: e.action, at: e.at, next: e.next?.plan ? { plan: e.next.plan, until: e.next.until } : null }));

const userOr404 = async (id, options) => {
  const u = await m.User.findByPk(id, { attributes: PERSON, ...options });
  if (!u) throw new AppError('Person not found.', 404, 'NOT_FOUND');
  return u;
};
const user = async (id) => {
  const u = await userOr404(id);
  const memberships = await m.OrganizationMember.findAll({ where: { userId: id }, include: [{ model: m.Organization, as: 'organization', attributes: ['id', 'name', 'status'] }], order: [['id', 'ASC']] });
  return {
    ...person(u, await adminRoles([id])),
    openSessions: await m.RefreshToken.count({ where: { userId: id, revokedAt: null, expiresAt: { [Op.gt]: new Date() } } }),
    businesses: memberships.filter((x) => x.organization).map((x) => ({ id: x.organization.id, name: x.organization.name, status: x.organization.status, role: x.role })),
    history: await historyOf({ targetUserId: id }),
  };
};

// ---- businesses ----------------------------------------------------------------------------------------------------------------------------------------------
const standing = async (ids) => {
  const now = new Date();
  const orgs = await m.Organization.findAll({ where: { id: ids }, attributes: ['id', 'planId'] });
  const accounts = new Map((await m.BillingAccount.findAll({ where: { organizationId: ids } })).map((a) => [a.organizationId, a]));
  const subs = new Map((await m.BillingSubscription.findAll({ where: { organizationId: ids, status: 'active', paidThrough: { [Op.gt]: now } } })).map((s) => [s.organizationId, s]));
  const plans = new Map((await m.Plan.findAll({ attributes: ['id', 'name'] })).map((p) => [p.id, p.name]));
  const modeOf = await modesOf(ids);
  return new Map(orgs.map((o) => {
    const a = accounts.get(o.id);
    const given = a && a.compPlanId && (!a.compUntil || a.compUntil > now);
    return [o.id, {
      plan: plans.get(o.planId) || null,
      paidUntil: subs.get(o.id)?.paidThrough || null,
      freeAccess: given ? { planId: a.compPlanId, plan: plans.get(a.compPlanId) || null, until: a.compUntil } : null,
      mode: modeOf(o.id),
    }];
  }));
};

const businesses = async (actor, { search = '', status, before } = {}) => {
  const named = seesPeople(actor);
  const where = {};
  if (search) {
    // searching by an address would tell a role without personal details whether that person is a customer, and where
    const people = !named ? [] : await m.User.findAll({ where: { email: { [Op.like]: like(search) } }, attributes: ['id'], limit: 200 });
    const theirs = people.length ? await m.OrganizationMember.findAll({ where: { userId: people.map((p) => p.id) }, attributes: ['organizationId'] }) : [];
    where[Op.or] = [{ name: { [Op.like]: like(search) } }, ...(theirs.length ? [{ id: theirs.map((t) => t.organizationId) }] : []), ...(number(search) ? [{ id: number(search) }] : [])];
  }
  if (status) where.status = status;
  if (before) where.id = { [Op.lt]: before };
  const rows = await m.Organization.findAll({ where, attributes: ['id', 'name', 'status', 'createdAt'], order: [['id', 'DESC']], limit: PAGE + 1 });
  const ids = rows.map((o) => o.id);
  const [owners, where_] = [named ? await ownersOf(ids) : null, await standing(ids)];
  return page(rows, (o) => ({ id: o.id, name: o.name, status: o.status, createdAt: o.createdAt, ...(named ? { owner: owners.get(o.id) || null } : {}), ...where_.get(o.id) }));
};

const businessOr404 = async (id, options) => {
  const o = await m.Organization.findByPk(id, { attributes: ['id', 'name', 'status', 'suspendedAt', 'website', 'industry', 'country', 'createdAt'], ...options });
  if (!o) throw new AppError('Business not found.', 404, 'NOT_FOUND');
  return o;
};
const business = async (actor, id) => {
  const o = await businessOr404(id);
  const now = new Date();
  const members = await m.OrganizationMember.findAll({ where: { organizationId: id }, include: [{ model: m.User, as: 'user', attributes: ['id', 'name', 'email', 'status'] }], order: [['id', 'ASC']] });
  const connected = (Model) => Model.count({ where: { organizationId: id, status: 'connected' } });
  const may = actor.access.can;
  return {
    id: o.id, name: o.name, status: o.status, suspendedAt: o.suspendedAt, website: o.website, industry: o.industry, country: o.country, createdAt: o.createdAt,
    ...(await standing([id])).get(id),
    members: seesPeople(actor) ? members.filter((x) => x.user).map((x) => ({ id: x.user.id, name: x.user.name, email: x.user.email, status: x.user.status, role: x.role })) : null,
    people: [...count(members, 'role')].map(([role, n]) => ({ role, count: n })),
    connections: { social: await connected(m.SocialAccount), meta: await connected(m.MetaAdAccount), google: await connected(m.GoogleAdAccount), stores: await connected(m.StoreConnection) },
    // what a suspension does and does not stop: posts wait, but ads already live belong to the customer's own ad account and keep running there
    scheduledPosts: await m.SocialPost.count({ where: { organizationId: id, status: 'scheduled' } }),
    liveCampaigns: await m.MetaCampaign.count({ where: { organizationId: id, status: 'ACTIVE' } }) + await m.GoogleCampaign.count({ where: { organizationId: id, status: 'ENABLED' } }),
    credits: may('credits.view') ? Number(await m.CreditLot.sum('remaining', { where: { organizationId: id, [Op.or]: [{ expiresAt: null }, { expiresAt: { [Op.gt]: now } }] } })) || 0 : null,
    freePlans: may('access.complimentary') ? (await m.Plan.findAll({ where: { billingPeriod: 'monthly', monthlyCredits: { [Op.gt]: 0 } }, attributes: ['id', 'name', 'monthlyCredits'], order: [['monthlyCredits', 'ASC']] })).map((p) => ({ id: p.id, name: p.name, monthlyCredits: p.monthlyCredits })) : [],
    history: await historyOf({ organizationId: id }).then((list) => (seesPeople(actor) ? list : withoutPeople(list))),
  };
};

// ---- suspending and restoring ------------------------------------------------------------------------------------------------------------------------------
const unchanged = (what, status) => new AppError(status === SUSPENDED ? `This ${what} is already suspended.` : `This ${what} is not suspended.`, 409, 'NOT_CHANGED');

// One business, inside a transaction. On restore, posts whose time passed meanwhile go back to drafts: they must not all go out at once.
const changeBusiness = async (actor, org, status, { reason, because = null }, transaction) => {
  await org.update({ status, suspendedAt: status === SUSPENDED ? new Date() : null }, { transaction });
  let postsToReschedule = 0;
  if (status === 'active') {
    [postsToReschedule] = await m.SocialPost.update({ status: 'draft', scheduledAt: null, holdReason: MISSED_WHILE_SUSPENDED }, {
      where: { organizationId: org.id, status: 'scheduled', scheduledAt: { [Op.lte]: new Date() }, publishAttemptAt: null }, transaction,
    });
  }
  await record(actor, {
    action: status === SUSPENDED ? 'customers.business_suspended' : 'customers.business_restored', entityType: 'business', entityId: org.id, organizationId: org.id, reason,
    previous: { status: status === SUSPENDED ? 'active' : SUSPENDED }, next: { status, ...(postsToReschedule ? { postsToReschedule } : {}), ...(because ? { with: because } : {}) },
  }, { transaction });
  return postsToReschedule;
};

const setBusinessStatus = async (actor, id, status, { reason, password }) => {
  await access.assertPassword(actor.user.id, password);
  return m.sequelize.transaction(async (transaction) => {
    const org = await businessOr404(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (org.status === status) throw unchanged('business', status);
    return { status, postsToReschedule: await changeBusiness(actor, org, status, { reason }, transaction) };
  });
};

// `withBusinesses`: the businesses this person owns too. Without it their businesses, and the other people in them, carry on.
const setUserStatus = async (actor, id, status, { reason, password, withBusinesses }) => {
  await access.assertPassword(actor.user.id, password);
  const member = status === SUSPENDED && await m.AdminMember.findOne({ where: { userId: id, [Op.or]: [{ status: 'active' }, { isPrimaryOwner: true }] } });
  if (member && member.isPrimaryOwner) throw new AppError('This is the primary owner of the Admin panel, who cannot be suspended.', 409, 'PRIMARY_OWNER');
  if (member) throw new AppError('This person is an administrator. Remove their admin access on the Administrators page first.', 409, 'IS_ADMINISTRATOR');
  const result = await m.sequelize.transaction(async (transaction) => {
    const u = await userOr404(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (u.status === status) throw unchanged('person', status);
    await u.update({ status, suspendedAt: status === SUSPENDED ? new Date() : null }, { transaction });
    const owned = withBusinesses ? await m.OrganizationMember.findAll({ where: { userId: id, role: 'owner' }, attributes: ['organizationId'], transaction }) : [];
    const orgs = owned.length ? await m.Organization.findAll({ where: { id: owned.map((o) => o.organizationId), status: { [Op.ne]: status } }, attributes: ['id', 'name', 'status', 'suspendedAt'], order: [['id', 'ASC']], transaction, lock: transaction.LOCK.UPDATE }) : [];
    for (const org of orgs) await changeBusiness(actor, org, status, { reason, because: u.email }, transaction);
    await record(actor, {
      action: status === SUSPENDED ? 'customers.user_suspended' : 'customers.user_restored', entityType: 'user', entityId: id, targetUserId: id, reason,
      previous: { status: status === SUSPENDED ? 'active' : SUSPENDED }, next: { status, ...(orgs.length ? { businesses: orgs.map((o) => `#${o.id} ${o.name}`).join(', ') } : {}) },
    }, { transaction });
    return { status, businesses: orgs.length };
  });
  if (status === SUSPENDED) await tokens.revokeAllUserTokens(id); // sign-in and refresh refuse them anyway; this also ends the sessions for good
  return result;
};

// ---- free access ---------------------------------------------------------------------------------------------------------------------------------------------
const giveFreeAccess = async (actor, id, { planId, until, reason, password }) => {
  await access.assertPassword(actor.user.id, password);
  await businessOr404(id);
  const plan = await m.Plan.findByPk(planId);
  if (!plan || plan.billingPeriod !== 'monthly') throw new AppError('Choose one of the monthly plans.', 422, 'VALIDATION_ERROR');
  if (until && new Date(until).getTime() > Date.now() + 5 * 366 * 86400000) throw new AppError('Choose an end date within five years, or no end date.', 422, 'VALIDATION_ERROR');
  return credits.setComp(id, {
    planSlug: plan.slug, until,
    record: (transaction, { before, after }) => record(actor, { action: 'customers.free_access_given', entityType: 'business', entityId: id, organizationId: id, reason, previous: before, next: after }, { transaction }),
  });
};
const endFreeAccess = async (actor, id, { reason, password }) => {
  await access.assertPassword(actor.user.id, password);
  await businessOr404(id);
  await credits.revokeComp(id, { record: (transaction, { before }) => record(actor, { action: 'customers.free_access_ended', entityType: 'business', entityId: id, organizationId: id, reason, previous: before }, { transaction }) });
  return { ended: true };
};

module.exports = { users, user, businesses, business, setUserStatus, setBusinessStatus, giveFreeAccess, endFreeAccess };
