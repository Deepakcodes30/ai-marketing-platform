// Admin sign-in. Being signed in to the app is not enough to reach the panel: an administrator also opens an admin session with their password (and,
// for some roles, a code from their authenticator app). The session ends after 30 idle minutes or 8 hours, and stops at once if their access changes.
const crypto = require('crypto');
const { Op } = require('sequelize');
const m = require('../../models');
const AppError = require('../../errors/AppError');
const audit = require('../pricing/audit');
const totp = require('../../utils/totp.util');
const { encrypt, decrypt } = require('../../utils/tokenEncryption.util');
const { comparePassword } = require('../../utils/password.util');
const roles = require('./roles.service');
const email = require('../email.service');

const SESSION_MS = 8 * 3600000;
const IDLE_MS = 30 * 60000;
const RECOVERY_CODES = 10;

const sha = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');
const needsMfa = (member, allowed) => allowed.mfaRequired || !!member.totpEnabledAt;
const sessionRequired = () => new AppError('Sign in to the Admin panel to continue.', 403, 'ADMIN_SESSION_REQUIRED');
const notAdmin = () => new AppError('You do not have access to this area.', 403, 'FORBIDDEN');

// who did it, for the audit log. `ctx` is { ip, userAgent, sessionId }.
const actorOf = (user, member, ctx = {}) => ({
  actorUserId: user.id, actorLabel: String(user.email).slice(0, 120), actorRole: member ? member.role : null,
  ip: ctx.ip || null, session: { id: ctx.sessionId || null, userAgent: String(ctx.userAgent || '').slice(0, 255) },
});
const log = (user, member, ctx, entry, options) => audit.record({ ...actorOf(user, member, ctx), entityType: 'admin_member', entityId: member ? member.id : null, targetUserId: user.id, ...entry }, options);

const memberOf = (userId) => m.AdminMember.scope('withSecrets').findOne({ where: { userId, status: 'active' } });
const requireMember = async (userId) => {
  const member = await memberOf(userId);
  if (!member) throw notAdmin();
  return member;
};

const passwordHashOf = async (userId) => (await m.User.scope('withSecrets').findByPk(userId, { attributes: ['id', 'passwordHash'] }))?.passwordHash || '';
// An account made with an outside sign-in has no password, and the panel asks for one at sign-in and before every sensitive change.
const SET_PASSWORD = 'Use "Forgot password" on the log-in page to set one';
const noPassword = () => new AppError(`Your account has no password yet, and the Admin panel needs one. ${SET_PASSWORD}, then come back.`, 403, 'PASSWORD_NOT_SET');
const assertHasPassword = async (userId) => { if (!(await passwordHashOf(userId))) throw noPassword(); };
const assertPassword = async (userId, password) => {
  const hash = await passwordHashOf(userId);
  if (!hash) throw noPassword();
  if (!hash || !password || !(await comparePassword(password, hash))) throw new AppError('That password is not correct.', 403, 'PASSWORD_INCORRECT');
};

const me = async (user) => {
  const member = await memberOf(user.id);
  if (!member) return null;
  const allowed = await roles.accessOf(member.role);
  return { role: member.role, roleLabel: allowed.label, permissions: allowed.permissions, mfaRequired: needsMfa(member, allowed), mfaEnabled: !!member.totpEnabledAt };
};

const createSession = async (user, member, mfa, ctx) => {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const session = await m.AdminSession.create({
    memberId: member.id, userId: user.id, tokenHash: sha(token), passwordMark: sha(await passwordHashOf(user.id)), mfa,
    expiresAt: new Date(now + SESSION_MS), lastSeenAt: new Date(now), ip: ctx.ip || null, userAgent: String(ctx.userAgent || '').slice(0, 255),
  });
  return { token, expiresAt: session.expiresAt, id: session.id };
};

const revokeSessions = (memberId, options = {}) => m.AdminSession.update({ revokedAt: new Date() }, { where: { memberId, revokedAt: null }, ...options });

// `keepDays` after a session ended (ran out or was closed) its row is deleted, in small pieces.
const cleanSessions = async ({ now = new Date(), keepDays = 30, piece = 1000 } = {}) => {
  const before = new Date(now.getTime() - keepDays * 86400000);
  let total = 0;
  for (let n = piece; n === piece; total += n) n = await m.AdminSession.destroy({ where: { [Op.or]: [{ expiresAt: { [Op.lt]: before } }, { revokedAt: { [Op.lt]: before } }] }, limit: piece });
  return total;
};

// -> { member, session, access } for a request that carries an admin session token, or throws.
const resolveSession = async (user, token) => {
  const member = await requireMember(user.id);
  if (!token) throw sessionRequired();
  const session = await m.AdminSession.findOne({ where: { tokenHash: sha(token), userId: user.id, memberId: member.id, revokedAt: null } });
  const now = Date.now();
  if (!session || session.expiresAt.getTime() <= now || session.lastSeenAt.getTime() <= now - IDLE_MS) throw sessionRequired();
  if (session.passwordMark !== sha(await passwordHashOf(user.id))) throw sessionRequired(); // the password was changed since
  const allowed = await roles.accessOf(member.role);
  if (needsMfa(member, allowed) && !session.mfa) throw sessionRequired();
  if (now - session.lastSeenAt.getTime() > 60000) await session.update({ lastSeenAt: new Date(now) });
  return { member, session, access: allowed };
};

// A code is good once: the time step it belongs to is recorded, and that step or an earlier one is never accepted again.
const useCode = async (member, secret, code) => {
  const step = totp.verify(secret, code);
  if (step === null) return false;
  const [used] = await m.AdminMember.update({ totpLastStep: step }, { where: { id: member.id, [Op.or]: [{ totpLastStep: null }, { totpLastStep: { [Op.lt]: step } }] } });
  return used === 1;
};

const normaliseRecovery = (code) => String(code || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
const useRecoveryCode = (member, code) => m.sequelize.transaction(async (transaction) => {
  const row = await m.AdminMember.scope('withSecrets').findByPk(member.id, { transaction, lock: transaction.LOCK.UPDATE });
  const codes = row.recoveryCodes || [];
  const hash = sha(normaliseRecovery(code));
  if (!codes.includes(hash)) return false;
  await row.update({ recoveryCodes: codes.filter((c) => c !== hash) }, { transaction });
  return true;
});

const newRecoveryCodes = () => Array.from({ length: RECOVERY_CODES }, () => totp.base32Encode(crypto.randomBytes(7)).slice(0, 10).replace(/(.{5})/, '$1-'));

const startMfaSetup = async (user, { password }) => {
  const member = await requireMember(user.id);
  if (member.totpEnabledAt) throw new AppError('Two-factor sign-in is already set up.', 409, 'MFA_ALREADY_ENABLED');
  await assertPassword(user.id, password);
  const secret = totp.generateSecret();
  await m.AdminMember.update({ totpSecret: encrypt(secret), totpLastStep: null }, { where: { id: member.id, totpEnabledAt: null } });
  return { secret, otpauthUrl: totp.otpauthUrl({ secret, account: user.email }) };
};

const enableMfa = async (user, { password, code }, ctx) => {
  const member = await requireMember(user.id);
  if (member.totpEnabledAt) throw new AppError('Two-factor sign-in is already set up.', 409, 'MFA_ALREADY_ENABLED');
  await assertPassword(user.id, password);
  if (!member.totpSecret) throw new AppError('Start the two-factor setup first.', 409, 'MFA_SETUP_REQUIRED');
  const secret = decrypt(member.totpSecret);
  const step = totp.verify(secret, code);
  if (step === null) throw new AppError('That code is not correct. Check the time on your phone and use the newest code.', 422, 'MFA_CODE_INCORRECT');
  const recoveryCodes = newRecoveryCodes();
  await m.sequelize.transaction(async (transaction) => {
    const [done] = await m.AdminMember.update(
      { totpEnabledAt: new Date(), totpLastStep: step, recoveryCodes: recoveryCodes.map((c) => sha(normaliseRecovery(c))) },
      { where: { id: member.id, totpEnabledAt: null }, transaction }
    );
    if (done !== 1) throw new AppError('Two-factor sign-in is already set up.', 409, 'MFA_ALREADY_ENABLED');
    await revokeSessions(member.id, { transaction });
    await log(user, member, ctx, { action: 'admin.mfa_enabled' }, { transaction });
  });
  await email.sendAdminSecurityEmail({ to: user.email, what: 'Two-factor sign-in was set up on your admin access.' }).catch(() => {});
  const session = await createSession(user, member, true, ctx);
  return { token: session.token, expiresAt: session.expiresAt, recoveryCodes };
};

const signIn = async (user, { password, code, recoveryCode }, ctx) => {
  const member = await requireMember(user.id);
  const refuse = async (reason, error) => {
    await log(user, member, ctx, { action: 'admin.signin_failed', reason });
    throw error;
  };
  try { await assertPassword(user.id, password); } catch (err) { await refuse('wrong password', err); }
  let mfa = false;
  if (member.totpEnabledAt) {
    if (recoveryCode) {
      if (!(await useRecoveryCode(member, recoveryCode))) await refuse('wrong recovery code', new AppError('That recovery code is not valid or has been used.', 422, 'MFA_CODE_INCORRECT'));
      await log(user, member, ctx, { action: 'admin.recovery_code_used' });
      await email.sendAdminSecurityEmail({ to: user.email, what: 'A recovery code was used to sign in to the Admin panel.' }).catch(() => {});
    } else {
      if (!code) throw new AppError('Enter the code from your authenticator app.', 403, 'MFA_CODE_REQUIRED');
      if (!(await useCode(member, decrypt(member.totpSecret), code))) await refuse('wrong code', new AppError('That code is not correct or was already used. Wait for the next one.', 422, 'MFA_CODE_INCORRECT'));
    }
    mfa = true;
  } else if ((await roles.accessOf(member.role)).mfaRequired) {
    throw new AppError('Your role needs two-factor sign-in. Set it up to continue.', 403, 'MFA_SETUP_REQUIRED');
  }
  const session = await createSession(user, member, mfa, ctx);
  await log(user, member, { ...ctx, sessionId: session.id }, { action: 'admin.signed_in' });
  return { token: session.token, expiresAt: session.expiresAt };
};

const signOut = async (session) => { await session.update({ revokedAt: new Date() }); };

// Removes an administrator's authenticator so they can set up a new one.
const clearMfa = async (member, options) => {
  await m.AdminMember.update({ totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: null }, { where: { id: member.id }, ...options });
  await revokeSessions(member.id, options);
};

module.exports = { cleanSessions, me, signIn, signOut, startMfaSetup, enableMfa, resolveSession, assertPassword, assertHasPassword, SET_PASSWORD, revokeSessions, clearMfa, actorOf, sha, SESSION_MS, IDLE_MS };
