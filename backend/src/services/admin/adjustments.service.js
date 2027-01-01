// Credit Management, one business at a time: find it, see what it has, and correct it. A correction is a new ledger entry with a reason in the audit log,
// written in one transaction; a balance is never edited. Also the read-only check that the ledger adds up.
const { Op } = require('sequelize');
const m = require('../../models');
const AppError = require('../../errors/AppError');
const access = require('./access.service');
const { record } = require('./pricing.service');
const credits = require('../credit.service');
const billingAudit = require('../billingAudit.service');
const { LIMITS, can } = require('../../config/adminRoles');

const DAY = 86400000;
const like = (text) => `%${String(text).replace(/[\\%_]/g, '\\$&')}%`;
const limitFor = (role) => LIMITS[role]?.creditAdjustment ?? null;

const ownersOf = async (organizationIds) => {
  const rows = await m.OrganizationMember.findAll({ where: { organizationId: organizationIds, role: 'owner' }, include: [{ model: m.User, as: 'user', attributes: ['name', 'email'] }], order: [['id', 'ASC']] });
  const owners = new Map();
  for (const r of rows) if (!owners.has(r.organizationId)) owners.set(r.organizationId, r.user ? { name: r.user.name, email: r.user.email } : null);
  return owners;
};

const modesOf = async (organizationIds) => {
  const rows = await m.BillingAccount.findAll({ where: { organizationId: organizationIds } });
  const byId = new Map(rows.map((r) => [r.organizationId, r]));
  return (id) => credits.resolveMode(byId.get(id));
};

const seesPeople = (actor) => can(actor.member.role, 'customers.pii.view');

// By business name or number, and by the owner's email for a role that may see it. Newest first when there is no search text.
const search = async (actor, text = '') => {
  const named = seesPeople(actor);
  const q = String(text).trim();
  let where = {};
  if (q) {
    const users = !named ? [] : await m.User.findAll({ where: { email: { [Op.like]: like(q) } }, attributes: ['id'], limit: 50 });
    const owned = users.length ? await m.OrganizationMember.findAll({ where: { userId: users.map((u) => u.id), role: 'owner' }, attributes: ['organizationId'] }) : [];
    where = { [Op.or]: [{ name: { [Op.like]: like(q) } }, ...(owned.length ? [{ id: owned.map((o) => o.organizationId) }] : []), ...(/^\d{1,9}$/.test(q) ? [{ id: Number(q) }] : [])] };
  }
  const orgs = await m.Organization.findAll({ where, attributes: ['id', 'name'], order: [['id', 'DESC']], limit: 20 });
  const ids = orgs.map((o) => o.id);
  const owners = named ? await ownersOf(ids) : null;
  const modeOf = await modesOf(ids);
  return { businesses: orgs.map((o) => ({ id: o.id, name: o.name, ...(named ? { owner: owners.get(o.id) || null } : {}), mode: modeOf(o.id) })) };
};

const organizationOr404 = async (id) => {
  const org = await m.Organization.findByPk(Number(id), { attributes: ['id', 'name'] });
  if (!org) throw new AppError('Business not found.', 404, 'NOT_FOUND');
  return org;
};

// What the business sees, for a business that is charged or measured. For one that is not, only what the ledger already holds: looking grants nothing.
const ledgerOf = async (organizationId) => {
  const now = credits.clock.now();
  const balance = await credits.balance(organizationId);
  if (balance.enabled) return { mode: balance.mode, balance: balance.balance, pending: balance.pending, plan: balance.plan, complimentary: balance.comp, lots: balance.lots };
  const lots = (await m.CreditLot.findAll({ where: { organizationId, remaining: { [Op.gt]: 0 }, [Op.or]: [{ expiresAt: null }, { expiresAt: { [Op.gt]: now } }] }, order: [['expiresAt', 'ASC'], ['id', 'ASC']] }))
    .map((l) => ({ source: l.source, remaining: l.remaining, granted: l.granted, expiresAt: l.expiresAt }));
  const plan = await credits.planOf(organizationId);
  return { mode: balance.mode, balance: lots.reduce((n, l) => n + l.remaining, 0), pending: 0, plan: plan ? { name: plan.name, slug: plan.slug } : null, complimentary: null, lots };
};

const business = async (actor, organizationId) => {
  const org = await organizationOr404(organizationId);
  const sub = await m.BillingSubscription.findByPk(org.id);
  const paidUntil = sub && sub.status === 'active' && sub.paidThrough > new Date() ? sub.paidThrough : null;
  const entries = await m.AdminAuditLog.findAll({ where: { organizationId: org.id, action: ['credits.added', 'credits.removed'] }, order: [['id', 'DESC']], limit: 20 });
  const named = seesPeople(actor);
  const ledger = await ledgerOf(org.id);
  if (!named && ledger.complimentary) ledger.complimentary = { until: ledger.complimentary.until }; // its note is free text
  return {
    id: org.id, name: org.name, ...(named ? { owner: (await ownersOf([org.id])).get(org.id) || null } : {}), paidUntil,
    ...ledger,
    history: (await credits.history(org.id, { limit: 25 })).map((t) => (named ? t : { ...t, note: null })),
    adjustments: entries.map((e) => ({ id: e.id, direction: e.action === 'credits.added' ? 'add' : 'remove', credits: e.newValue?.credits ?? null, ...(named ? { by: e.actorLabel, reason: e.reason } : {}), createdAt: e.createdAt })),
    maxAdjustment: limitFor(actor.member.role),
  };
};

const adjust = async (actor, organizationId, { direction, amount, expiresInDays = null, requestKey, reason, password }) => {
  await access.assertPassword(actor.user.id, password);
  const limit = limitFor(actor.member.role);
  if (limit !== null && amount > limit) throw new AppError(`Your role can adjust at most ${limit} credits at a time.`, 403, 'ADJUSTMENT_LIMIT', { limit });
  const org = await organizationOr404(organizationId);
  const adding = direction === 'add';
  const expiresAt = adding && expiresInDays ? new Date(credits.clock.now().getTime() + expiresInDays * DAY) : null;
  const result = await credits.adjust({
    organizationId: org.id, direction, amount, expiresAt, requestKey, createdBy: actor.user.id,
    record: (transaction, { before, after }) => record(actor, {
      action: adding ? 'credits.added' : 'credits.removed', entityType: 'business', entityId: org.id, organizationId: org.id, reason,
      previous: { balance: before }, next: { balance: after, credits: amount, ...(adding ? { expiresAt } : {}) },
    }, { transaction }),
  });
  return { applied: result.applied, balance: result.applied ? result.after : undefined };
};

// Does every credit add up? Read-only; the same checks as `billing-admin.js audit`, for the credit records.
const check = async () => {
  const findings = [...await billingAudit.ledger(null), ...await billingAudit.holds(null)];
  return { ok: !findings.some((f) => f.severity === 'error'), checkedAt: new Date(), errors: findings.filter((f) => f.severity === 'error').length, warnings: findings.filter((f) => f.severity === 'warn').length, findings: findings.slice(0, 100) };
};

module.exports = { search, business, adjust, check, like, ownersOf, modesOf };
