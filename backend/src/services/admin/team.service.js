// Managing administrators (Super Admin only) and accepting an invitation. Every change is written to the audit log in the same transaction.
const crypto = require('crypto');
const { Op } = require('sequelize');
const m = require('../../models');
const AppError = require('../../errors/AppError');
const audit = require('../pricing/audit');
const access = require('./access.service');
const email = require('../email.service');
const roles = require('./roles.service');

const INVITE_MS = 72 * 3600000;
const { SUPER } = roles;
const normalise = (value) => String(value || '').trim().toLowerCase();

const stateOf = (inv, now = Date.now()) => (inv.acceptedAt ? 'accepted' : inv.revokedAt ? 'revoked' : inv.expiresAt.getTime() <= now ? 'expired' : 'pending');
const open = { acceptedAt: null, revokedAt: null };
const maskEmail = (value) => { const [name, domain] = String(value).split('@'); return `${name.slice(0, 1)}***@${domain || ''}`; };

const record = (actor, entry, options) => audit.record({ ...access.actorOf(actor.user, actor.member, actor.ctx), ...entry }, options);

const members = async () => {
  const rows = await m.AdminMember.findAll({ order: [['id', 'ASC']] });
  const users = new Map((await m.User.findAll({ where: { id: rows.map((r) => r.userId) }, attributes: ['id', 'name', 'email'] })).map((u) => [u.id, u]));
  const labels = await roles.labels();
  return rows.map((r) => ({ id: r.id, userId: r.userId, name: users.get(r.userId)?.name || null, email: users.get(r.userId)?.email || null, role: r.role, roleLabel: labels[r.role] || r.role, status: r.status, primaryOwner: !!r.isPrimaryOwner, mfaEnabled: !!r.totpEnabledAt, since: r.createdAt }));
};

const invitations = async () => {
  const labels = await roles.labels();
  return (await m.AdminInvitation.findAll({ order: [['id', 'DESC']], limit: 100 }))
    .map((i) => ({ id: i.id, email: i.email, role: i.role, roleLabel: labels[i.role] || i.role, state: stateOf(i), expiresAt: i.expiresAt, createdAt: i.createdAt }));
};

const roleOrRefuse = async (key) => {
  const role = await roles.get(key);
  if (!role) throw new AppError('Choose one of the roles.', 422, 'VALIDATION_ERROR');
  return role;
};

const invite = async (actor, { email: address, role, reason, password }) => {
  const { label } = await roleOrRefuse(role);
  await access.assertPassword(actor.user.id, password);
  const to = normalise(address);
  email.assertPlainRecipient(to);
  const existingUser = await m.User.findOne({ where: { email: to }, attributes: ['id'] });
  const existing = existingUser && await m.AdminMember.findOne({ where: { userId: existingUser.id } });
  if (existing && existing.status !== 'removed') throw new AppError('That person already has admin access. Change their role or status instead.', 409, 'ALREADY_ADMIN');

  const token = crypto.randomBytes(32).toString('hex');
  const invitation = await m.sequelize.transaction(async (transaction) => {
    await m.AdminInvitation.update({ revokedAt: new Date(), revokedBy: actor.user.id }, { where: { email: to, ...open }, transaction });
    const row = await m.AdminInvitation.create({ email: to, role, tokenHash: access.sha(token), invitedBy: actor.user.id, expiresAt: new Date(Date.now() + INVITE_MS) }, { transaction });
    await record(actor, { action: 'admin.invited', entityType: 'admin_invitation', entityId: row.id, next: { email: to, role }, reason }, { transaction });
    return row;
  });
  let emailSent = true;
  await email.sendAdminInvitationEmail({ to, inviterName: actor.user.name, roleLabel: label, rawToken: token }).catch(() => { emailSent = false; });
  return { id: invitation.id, emailSent, expiresAt: invitation.expiresAt };
};

const revokeInvitation = async (actor, id, { reason, password }) => {
  await access.assertPassword(actor.user.id, password);
  await m.sequelize.transaction(async (transaction) => {
    const [done] = await m.AdminInvitation.update({ revokedAt: new Date(), revokedBy: actor.user.id }, { where: { id, ...open }, transaction });
    if (done !== 1) throw new AppError('That invitation is no longer open.', 404, 'NOT_FOUND');
    await record(actor, { action: 'admin.invitation_revoked', entityType: 'admin_invitation', entityId: id, reason }, { transaction });
  });
};

const byToken = (token, options) => m.AdminInvitation.findOne({ where: { tokenHash: access.sha(token) }, ...options });

const preview = async (token) => {
  const inv = await byToken(token);
  if (!inv) throw new AppError('This invitation link is not valid.', 404, 'NOT_FOUND');
  return { state: stateOf(inv), roleLabel: (await roles.get(inv.role))?.label || inv.role, emailHint: maskEmail(inv.email) };
};

// The person is signed in (so their address is verified) and must be the one the invitation was sent to.
const accept = async (user, token, ctx) => m.sequelize.transaction(async (transaction) => {
  const inv = await byToken(token, { transaction, lock: transaction.LOCK.UPDATE });
  if (!inv) throw new AppError('This invitation link is not valid.', 404, 'NOT_FOUND');
  if (stateOf(inv) !== 'pending') throw new AppError('This invitation can no longer be used.', 410, 'INVITATION_CLOSED');
  if (normalise(user.email) !== inv.email) throw new AppError(`This invitation was sent to ${maskEmail(inv.email)}. Sign in with that address.`, 403, 'INVITATION_WRONG_ACCOUNT');
  const inviter = await m.AdminMember.findOne({ where: { userId: inv.invitedBy, role: SUPER, status: 'active' }, transaction });
  if (!inviter) throw new AppError('This invitation can no longer be used.', 410, 'INVITATION_CLOSED'); // whoever sent it no longer has that authority

  const role = await roles.get(inv.role);
  if (!role) throw new AppError('This invitation can no longer be used.', 410, 'INVITATION_CLOSED'); // the role is gone

  await access.assertHasPassword(user.id); // before the invitation is used up: without one they could never sign in to the panel

  let member = await m.AdminMember.findOne({ where: { userId: user.id }, transaction, lock: transaction.LOCK.UPDATE });
  if (member && member.status !== 'removed') throw new AppError('You already have admin access.', 409, 'ALREADY_ADMIN');
  const values = { role: inv.role, status: 'active', grantedBy: inv.invitedBy, totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: null };
  member = member ? await member.update(values, { transaction }) : await m.AdminMember.create({ userId: user.id, ...values }, { transaction });
  await inv.update({ acceptedAt: new Date(), acceptedBy: user.id }, { transaction });
  await audit.record({ ...access.actorOf(user, member, ctx), action: 'admin.invitation_accepted', entityType: 'admin_member', entityId: member.id, next: { role: inv.role }, targetUserId: user.id }, { transaction });
  return { role: member.role, roleLabel: role.label };
});

// Locks the Super Admin rows first, so two of them acting on each other at the same moment cannot both succeed and leave none.
const lockSupers = (transaction) => m.AdminMember.findAll({ where: { role: SUPER, status: 'active' }, transaction, lock: transaction.LOCK.UPDATE });
const targetFor = async (actor, id, transaction) => {
  const supers = await lockSupers(transaction);
  if (!supers.some((s) => s.userId === actor.user.id)) throw new AppError('Your role does not allow this.', 403, 'FORBIDDEN');
  const target = await m.AdminMember.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  if (!target) throw new AppError('Administrator not found.', 404, 'NOT_FOUND');
  if (target.userId === actor.user.id) throw new AppError('You cannot change your own access. Ask another Super Admin.', 409, 'OWN_ACCESS');
  if (target.isPrimaryOwner) throw new AppError('This is the primary owner. No other administrator can change their access or two-factor sign-in.', 409, 'PRIMARY_OWNER');
  return { supers, target };
};

const updateMember = async (actor, id, { role, status, reason, password }) => {
  if (role) await roleOrRefuse(role);
  await access.assertPassword(actor.user.id, password);
  return m.sequelize.transaction(async (transaction) => {
    const { supers, target } = await targetFor(actor, id, transaction);
    const next = { role: role || target.role, status: status || target.status };
    const previous = { role: target.role, status: target.status };
    if (next.role === previous.role && next.status === previous.status) return { changed: false };
    if (target.status === 'removed') throw new AppError('This person was removed. Invite them again.', 409, 'MEMBER_REMOVED');
    const losesSuper = target.role === SUPER && target.status === 'active' && (next.role !== SUPER || next.status !== 'active');
    if (losesSuper && supers.length <= 1) throw new AppError('The last Super Admin cannot be removed.', 409, 'LAST_SUPER_ADMIN');
    await target.update(next, { transaction });
    if (next.status === 'removed') await access.clearMfa(target, { transaction });
    else await access.revokeSessions(target.id, { transaction }); // they sign in again under the new access
    const user = await m.User.findByPk(target.userId, { attributes: ['id', 'email'], transaction });
    if (next.status !== 'active' && user) await m.AdminInvitation.update({ revokedAt: new Date(), revokedBy: actor.user.id }, { where: { email: normalise(user.email), ...open }, transaction });
    await record(actor, { action: 'admin.member_changed', entityType: 'admin_member', entityId: target.id, previous, next, reason, targetUserId: target.userId }, { transaction });
    return { changed: true };
  });
};

const resetMfa = async (actor, id, { reason, password }) => {
  await access.assertPassword(actor.user.id, password);
  const userId = await m.sequelize.transaction(async (transaction) => {
    const { target } = await targetFor(actor, id, transaction);
    if (target.role === SUPER) throw new AppError('A Super Admin’s two-factor sign-in is reset only by the server command.', 409, 'SERVER_COMMAND_ONLY');
    await access.clearMfa(target, { transaction });
    await record(actor, { action: 'admin.mfa_reset', entityType: 'admin_member', entityId: target.id, reason, targetUserId: target.userId }, { transaction });
    return target.userId;
  });
  const user = await m.User.findByPk(userId, { attributes: ['email'] });
  if (user) await email.sendAdminSecurityEmail({ to: user.email, what: 'Your two-factor sign-in was reset by a Super Admin. You will set it up again at your next sign-in.' }).catch(() => {});
};

// `area` is the first part of an action's name: admin, pricing, credits, costs, customers.
const auditEntries = async ({ before, action, area, organizationId, limit = 50 }) => {
  const where = {};
  if (before) where.id = { [Op.lt]: before };
  if (action) where.action = action;
  else if (area) where.action = { [Op.like]: `${area}.%` };
  if (organizationId) where.organizationId = organizationId;
  const rows = await m.AdminAuditLog.findAll({ where, order: [['id', 'DESC']], limit: limit + 1 });
  return {
    entries: rows.slice(0, limit).map((r) => ({ id: r.id, at: r.createdAt, actor: r.actorLabel, role: r.actorRole, action: r.action, entityType: r.entityType, entityId: r.entityId, previous: r.previousValue, next: r.newValue, reason: r.reason, ip: r.ip, organizationId: r.organizationId, targetUserId: r.targetUserId })),
    nextBefore: rows.length > limit ? rows[limit - 1].id : null,
  };
};

// ---- server commands only (scripts/admin.js). There is no web route to these.
const SERVER = { actorLabel: 'server:cli' };

// The account behind an address, for becoming the owner: it exists, its address is verified, and it has a password (the panel cannot be opened without one).
const ownerAccount = async (to) => {
  const user = await m.User.scope('withSecrets').findOne({ where: { email: to }, attributes: ['id', 'email', 'isEmailVerified', 'passwordHash', 'status'] });
  if (!user) throw new Error(`There is no account for ${to}. Sign up in the app with that address first, verify it, then run this again.`);
  if (!user.isEmailVerified) throw new Error(`The account ${to} has not verified its email address. Verify it first, then run this again.`);
  if (!user.passwordHash) throw new Error(`The account ${to} has no password, and the Admin panel needs one. ${access.SET_PASSWORD}, then run this again.`);
  if (user.status === 'suspended') throw new Error(`The account ${to} is suspended.`);
  return user;
};

// Creates the FIRST Super Admin, who is the primary owner. Refuses if there is or ever was one. Run again for the same person it changes nothing and says so; run twice at
// once, one of them wins (one member per account and one primary owner are unique in the database).
const bootstrap = async (address, tries = 5) => {
  const to = normalise(address);
  if (!to) throw new Error('Set ADMIN_SUPER_EMAIL to the email address of the account that should become Super Admin.');
  const user = await ownerAccount(to);
  const already = async () => {
    const mine = await m.AdminMember.findOne({ where: { userId: user.id, role: SUPER, status: 'active', isPrimaryOwner: true } });
    if (mine) return { email: user.email, already: true };
    throw new Error('A Super Admin already exists. Administrators are now managed in the Admin panel.');
  };
  if (await m.AdminMember.count({ where: { role: SUPER } })) return already();
  return m.sequelize.transaction(async (transaction) => {
    let member = await m.AdminMember.findOne({ where: { userId: user.id }, transaction, lock: transaction.LOCK.UPDATE });
    if (member?.isPrimaryOwner) return { email: user.email, already: true }; // the same command, run a moment earlier
    const values = { role: SUPER, status: 'active', grantedBy: null, isPrimaryOwner: true };
    member = member ? await member.update(values, { transaction }) : await m.AdminMember.create({ userId: user.id, ...values }, { transaction });
    await audit.record({ ...SERVER, action: 'admin.bootstrapped', entityType: 'admin_member', entityId: member.id, next: { role: SUPER, primaryOwner: true }, targetUserId: user.id }, { transaction });
    return { email: user.email };
  }).catch((err) => {
    if (err.name === 'SequelizeUniqueConstraintError') return already();
    if (err.parent?.code === 'ER_LOCK_DEADLOCK' && tries > 1) return bootstrap(address, tries - 1); // the other one may not have finished yet: look again
    throw err;
  });
};

// Only for an installation whose owner could not be told from the audit log. Once there is an owner it stays.
const hasOwner = (options) => m.AdminMember.count({ where: { isPrimaryOwner: true }, ...options }).then((n) => n > 0);
const setOwner = async (address, reason) => {
  if (!reason) throw new Error('Give a reason: --reason "why"');
  const user = await ownerAccount(normalise(address));
  return m.sequelize.transaction(async (transaction) => {
    await lockSupers(transaction);
    if (await hasOwner({ transaction })) throw new Error('There is a primary owner already, and that does not change.');
    const member = await m.AdminMember.findOne({ where: { userId: user.id, role: SUPER, status: 'active' }, transaction });
    if (!member) throw new Error(`${user.email} is not an active Super Admin.`);
    await member.update({ isPrimaryOwner: true }, { transaction });
    await audit.record({ ...SERVER, action: 'admin.owner_set', entityType: 'admin_member', entityId: member.id, reason, next: { primaryOwner: true }, targetUserId: user.id }, { transaction });
    return { email: user.email };
  });
};

const resetMfaFromServer = async (address, reason) => {
  if (!reason) throw new Error('Give a reason: --reason "why"');
  const user = await m.User.findOne({ where: { email: normalise(address) }, attributes: ['id', 'email'] });
  const member = user && await m.AdminMember.findOne({ where: { userId: user.id } });
  if (!member) throw new Error(`${address || '(no address)'} is not an administrator.`);
  await m.sequelize.transaction(async (transaction) => {
    await access.clearMfa(member, { transaction });
    await audit.record({ ...SERVER, action: 'admin.mfa_reset', entityType: 'admin_member', entityId: member.id, reason, targetUserId: user.id }, { transaction });
  });
  await email.sendAdminSecurityEmail({ to: user.email, what: 'Your two-factor sign-in was reset on the server. You will set it up again at your next sign-in.' }).catch(() => {});
  return { email: user.email };
};

module.exports = { members, invitations, invite, revokeInvitation, preview, accept, updateMember, resetMfa, auditEntries, hasOwner, setOwner, bootstrap, resetMfaFromServer, INVITE_MS };
