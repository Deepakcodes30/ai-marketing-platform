const { Op } = require('sequelize');
const { sequelize, Organization, OrganizationMember, OrganizationInvitation, User } = require('../models');
const AppError = require('../errors/AppError');
const env = require('../config/env');
const { assertMembership } = require('./organizationAccess.service');
const { generateRawToken, hashToken } = require('../utils/generateToken.util');
const emailService = require('./email.service');
const entitlements = require('./entitlements.service');

// Who may do what with the team:
//   owner  invites anyone (admin, editor, viewer), changes anyone's role (but not another owner's), removes anyone but an owner.
//   admin  invites editors and viewers, changes an editor's or viewer's role between those two, removes editors and viewers.
//   everyone can see the team and can leave (an owner cannot leave: a business must keep an owner).
// Roles are read from the database on every request, so a change or a removal takes effect immediately.
const MANAGERS = ['owner', 'admin'];
const MAX_PENDING = 50;
const ASSIGNABLE = { owner: ['admin', 'editor', 'viewer'], admin: ['editor', 'viewer'] };

const normEmail = (e) => String(e || '').trim().toLowerCase();
const maskEmail = (e) => { const [u, d] = String(e).split('@'); return `${u.slice(0, 1)}${'*'.repeat(Math.max(u.length - 1, 2))}@${d}`; };
const expiryFromNow = () => new Date(Date.now() + env.tokens.invitationExpiryDays * 86400000);
const isExpired = (inv) => new Date(inv.expiresAt).getTime() <= Date.now();
const publicInvitation = (inv) => ({ id: inv.id, email: inv.email, role: inv.role, status: inv.status === 'pending' && isExpired(inv) ? 'expired' : inv.status, expiresAt: inv.expiresAt, lastSentAt: inv.lastSentAt, createdAt: inv.createdAt });

const mayAssign = (actorRole, role) => (ASSIGNABLE[actorRole] || []).includes(role);

const listMembers = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const rows = await OrganizationMember.findAll({ where: { organizationId }, include: [{ model: User, as: 'user', attributes: ['id', 'name', 'email'] }], order: [['createdAt', 'ASC'], ['id', 'ASC']] });
  const order = { owner: 0, admin: 1, editor: 2, viewer: 3 };
  return rows.map((m) => ({ userId: m.userId, name: m.user ? m.user.name : '', email: m.user ? m.user.email : '', role: m.role, joinedAt: m.createdAt, isYou: m.userId === userId }))
    .sort((a, b) => order[a.role] - order[b.role]);
};

const listInvitations = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, MANAGERS);
  const rows = await OrganizationInvitation.findAll({ where: { organizationId, status: 'pending' }, order: [['createdAt', 'DESC']] });
  return rows.map(publicInvitation);
};

const send = async (inv, organization, inviterName, rawToken) => {
  try {
    await emailService.sendInvitationEmail({ to: inv.email, organizationName: organization.name, inviterName, role: inv.role, rawToken });
    await inv.update({ lastSentAt: new Date() });
    return true;
  } catch (err) {
    return false; // the invitation is saved; the person is told the email did not go and can send it again
  }
};

const invite = async (organizationId, userId, { email, role }) => {
  const me = await assertMembership(organizationId, userId, MANAGERS);
  if (!mayAssign(me.role, role)) throw new AppError(role === 'admin' ? 'Only the owner can invite an admin.' : 'You cannot invite someone with that role.', 403, 'FORBIDDEN');
  const address = normEmail(email);
  const existingUser = await User.findOne({ where: { email: address }, attributes: ['id'] });
  if (existingUser && await OrganizationMember.findOne({ where: { organizationId, userId: existingUser.id } })) throw new AppError('That person is already in this business.', 409, 'ALREADY_MEMBER');

  const organization = await Organization.findByPk(organizationId);
  const inviter = await User.findByPk(userId, { attributes: ['name'] });
  const rawToken = generateRawToken();
  const fresh = { role, tokenHash: hashToken(rawToken), expiresAt: expiryFromNow(), invitedBy: userId, status: 'pending' };

  let inv = await OrganizationInvitation.scope('withSecrets').findOne({ where: { organizationId, email: address, status: 'pending' } });
  if (inv) await inv.update(fresh); // inviting the same address again changes the role and sends a new link
  else {
    const pending = await OrganizationInvitation.count({ where: { organizationId, status: 'pending', expiresAt: { [Op.gt]: new Date() } } });
    if (pending >= MAX_PENDING) throw new AppError(`There are already ${MAX_PENDING} open invitations. Cancel some before inviting more.`, 400, 'TOO_MANY_INVITATIONS');
    // a waiting invitation holds a seat under the plan (checked and created under one lock)
    inv = await entitlements.withSeat(organizationId, { includePending: true }, () => OrganizationInvitation.scope('withSecrets').create({ organizationId, email: address, ...fresh }));
  }
  const emailSent = await send(inv, organization, inviter ? inviter.name : 'A teammate', rawToken);
  return { invitation: publicInvitation(await OrganizationInvitation.findByPk(inv.id)), emailSent };
};

const findOwnInvitation = async (organizationId, invitationId, scope = 'defaultScope') => {
  const inv = await OrganizationInvitation.scope(scope).findOne({ where: { id: invitationId, organizationId } });
  if (!inv) throw new AppError('Invitation not found.', 404, 'NOT_FOUND');
  return inv;
};

const resendInvitation = async (organizationId, userId, invitationId) => {
  const me = await assertMembership(organizationId, userId, MANAGERS);
  const inv = await findOwnInvitation(organizationId, invitationId, 'withSecrets');
  if (inv.status !== 'pending') throw new AppError('This invitation is no longer open.', 400, 'VALIDATION_ERROR');
  if (!mayAssign(me.role, inv.role)) throw new AppError('You cannot manage an invitation for that role.', 403, 'FORBIDDEN');
  const rawToken = generateRawToken();
  await inv.update({ tokenHash: hashToken(rawToken), expiresAt: expiryFromNow(), invitedBy: userId });
  const organization = await Organization.findByPk(organizationId);
  const inviter = await User.findByPk(userId, { attributes: ['name'] });
  const emailSent = await send(inv, organization, inviter ? inviter.name : 'A teammate', rawToken);
  return { invitation: publicInvitation(await OrganizationInvitation.findByPk(inv.id)), emailSent };
};

const revokeInvitation = async (organizationId, userId, invitationId) => {
  const me = await assertMembership(organizationId, userId, MANAGERS);
  const inv = await findOwnInvitation(organizationId, invitationId);
  if (inv.status !== 'pending') throw new AppError('This invitation is no longer open.', 400, 'VALIDATION_ERROR');
  if (!mayAssign(me.role, inv.role)) throw new AppError('You cannot manage an invitation for that role.', 403, 'FORBIDDEN');
  await inv.update({ status: 'revoked' });
  return { revoked: true };
};

const changeRole = async (organizationId, userId, targetUserId, role) => {
  const me = await assertMembership(organizationId, userId, MANAGERS);
  if (Number(targetUserId) === userId) throw new AppError('You cannot change your own role.', 400, 'VALIDATION_ERROR');
  const target = await OrganizationMember.findOne({ where: { organizationId, userId: targetUserId } });
  if (!target) throw new AppError('That person is not in this business.', 404, 'NOT_FOUND');
  if (target.role === 'owner') throw new AppError('An owner\'s role cannot be changed.', 403, 'FORBIDDEN');
  if (!mayAssign(me.role, target.role) || !mayAssign(me.role, role)) throw new AppError('You do not have permission to make that change.', 403, 'FORBIDDEN');
  await target.update({ role });
  return { userId: target.userId, role: target.role };
};

const removeMember = async (organizationId, userId, targetUserId) => {
  const me = await assertMembership(organizationId, userId);
  const self = Number(targetUserId) === userId;
  if (!self && !MANAGERS.includes(me.role)) throw new AppError('You do not have permission to remove that person.', 403, 'FORBIDDEN'); // before looking anyone up
  const target = self ? me : await OrganizationMember.findOne({ where: { organizationId, userId: targetUserId } });
  if (!target) throw new AppError('That person is not in this business.', 404, 'NOT_FOUND');
  if (target.role === 'owner') throw new AppError(self ? 'An owner cannot leave: a business must keep an owner.' : 'An owner cannot be removed.', 403, 'FORBIDDEN');
  if (!self && (!MANAGERS.includes(me.role) || !mayAssign(me.role, target.role))) throw new AppError('You do not have permission to remove that person.', 403, 'FORBIDDEN');
  await sequelize.transaction(async (transaction) => {
    await target.destroy({ transaction });
    // If this was the business they last worked in, the next sign-in must not open it.
    await User.update({ lastActiveOrganizationId: null }, { where: { id: target.userId, lastActiveOrganizationId: organizationId }, transaction });
  });
  return { removed: true, left: self };
};

// ---- the person who received the link ----

const loadByToken = async (rawToken) => {
  if (!rawToken || typeof rawToken !== 'string' || rawToken.length > 200) throw new AppError('This invitation link is not valid.', 404, 'INVITATION_INVALID');
  const inv = await OrganizationInvitation.scope('withSecrets').findOne({ where: { tokenHash: hashToken(rawToken) }, include: [{ model: Organization, as: 'organization', attributes: ['id', 'name'] }, { model: User, as: 'inviter', attributes: ['name'] }] });
  if (!inv) throw new AppError('This invitation link is not valid.', 404, 'INVITATION_INVALID');
  return inv;
};

const stateOf = (inv) => (inv.status === 'pending' && isExpired(inv) ? 'expired' : inv.status);

// Anyone holding the link can see who invited them and to what; the address is shown only to the person it belongs to once they are signed in.
const preview = async (rawToken) => {
  const inv = await loadByToken(rawToken);
  return { organizationName: inv.organization ? inv.organization.name : '', inviterName: inv.inviter ? inv.inviter.name : null, role: inv.role, state: stateOf(inv), emailHint: maskEmail(inv.email) };
};

const accept = async (userId, rawToken) => {
  const inv = await loadByToken(rawToken);
  const state = stateOf(inv);
  if (state === 'revoked') throw new AppError('This invitation was cancelled. Ask for a new one.', 410, 'INVITATION_REVOKED');
  if (state === 'expired') throw new AppError('This invitation has expired. Ask for a new one.', 410, 'INVITATION_EXPIRED');
  const user = await User.findByPk(userId, { attributes: ['id', 'email', 'isEmailVerified'] });
  if (!user || normEmail(user.email) !== normEmail(inv.email)) throw new AppError(`This invitation was sent to ${maskEmail(inv.email)}. Sign in with that address to accept it.`, 403, 'INVITATION_WRONG_ACCOUNT');
  if (!user.isEmailVerified) throw new AppError('Verify your email address first.', 403, 'EMAIL_NOT_VERIFIED');

  const existing = await OrganizationMember.findOne({ where: { organizationId: inv.organizationId, userId } });
  if (state === 'accepted' && !existing) throw new AppError('This invitation was already used.', 410, 'INVITATION_USED');
  if (!existing) {
    // the seat is checked against the people already in the business, and taken, under one lock: two people accepting at once cannot both take the last seat
    await entitlements.withSeat(inv.organizationId, { includePending: false }, () => sequelize.transaction(async (transaction) => {
      const claimed = await OrganizationInvitation.update({ status: 'accepted', acceptedBy: userId, acceptedAt: new Date() }, { where: { id: inv.id, status: 'pending' }, transaction });
      if (!claimed[0]) throw new AppError('This invitation was already used.', 410, 'INVITATION_USED');
      await OrganizationMember.create({ organizationId: inv.organizationId, userId, role: inv.role }, { transaction });
    }));
  }
  return { organizationId: inv.organizationId, organizationName: inv.organization ? inv.organization.name : '', role: existing ? existing.role : inv.role, alreadyMember: !!existing };
};

module.exports = { listMembers, listInvitations, invite, resendInvitation, revokeInvitation, changeRole, removeMember, preview, accept };
