const { Op } = require('sequelize');
const { SocialAccount, SocialAccountSnapshot } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { encrypt, decrypt } = require('../utils/tokenEncryption.util');
const { signState, verifyState } = require('../utils/oauthState.util');
const { logHttpError } = require('../utils/httpErrorLog.util');
const { isMetaRevokedTokenError } = require('../utils/metaErrors.util');
const connectors = require('./social/connectors');
const platforms = require('./social/platforms');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

// The connect options the screen can show: one per connector, with whether this server has the keys for it.
const listProviders = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return connectors.list().map((c) => ({
    id: c.id,
    label: c.label,
    description: c.description,
    requirements: c.requirements,
    platforms: c.platforms.map((id) => {
      const adapter = platforms.get(id);
      return { id, label: adapter ? adapter.label : id };
    }),
    configured: !!c.isConfigured(),
  }));
};

const requireConnector = (providerId) => {
  const connector = connectors.get(providerId);
  if (!connector) throw new AppError('Unknown connection type.', 400, 'VALIDATION_ERROR');
  return connector;
};

// Step 1 of OAuth: build the URL to redirect the browser to. Untested against the real consent screens - the endpoints and
// scopes are accurate per each provider's documented OAuth flow, but OAuth needs a person completing a real consent screen.
const buildAuthUrl = async (organizationId, userId, providerId = 'meta') => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const connector = requireConnector(providerId);
  if (!connector.isConfigured()) {
    throw new AppError(
      connector.id === 'meta'
        ? 'Meta App ID is not configured. Set META_APP_ID (and META_APP_SECRET) in your .env once you have a Meta Developer App.'
        : `${connector.label} is not set up on this server yet, so it cannot be connected. Ask whoever runs the server to add its keys.`,
      500,
      'CONFIGURATION_ERROR'
    );
  }
  const state = await signState({ organizationId, userId, provider: connector.id });
  return connector.authUrl(state);
};

// Saves one account a connector found. The same account connected again (any way) is updated in place, never duplicated.
const saveAccount = async (organizationId, userId, a) => {
  const [row] = await SocialAccount.unscoped().findOrCreate({
    where: { organizationId, platform: a.platform, platformAccountId: a.platformAccountId },
    defaults: {
      organizationId,
      platform: a.platform,
      platformAccountId: a.platformAccountId,
      accountName: a.accountName,
      profilePictureUrl: a.profilePictureUrl,
      accessToken: encrypt(a.accessToken),
      refreshToken: a.refreshToken ? encrypt(a.refreshToken) : null,
      tokenExpiresAt: a.tokenExpiresAt,
      connectionMethod: a.connectionMethod,
      metadata: a.metadata || null,
      connectedByUserId: userId,
      status: 'connected',
    },
  });
  await row.update({
    accountName: a.accountName,
    ...(a.profilePictureUrl ? { profilePictureUrl: a.profilePictureUrl } : {}),
    accessToken: encrypt(a.accessToken),
    ...(a.refreshToken ? { refreshToken: encrypt(a.refreshToken) } : {}),
    tokenExpiresAt: a.tokenExpiresAt,
    connectionMethod: a.connectionMethod,
    ...(a.metadata ? { metadata: a.metadata } : {}),
    status: 'connected',
  });
  return row;
};

// Step 2: the provider redirects back here with a code. The connector trades it for tokens and returns the accounts found; they
// are stored here. Returns what was connected and any notices to show the person (for example "no Instagram is linked").
const handleCallback = async (providerId, code, state) => {
  const connector = requireConnector(providerId);
  const payload = await verifyState(state);
  // A callback must belong to the same connection type that started it (state from before connectors existed means Meta).
  if ((payload.provider || 'meta') !== connector.id) {
    throw new AppError('This connection attempt does not match this address. Please try connecting again.', 400, 'VALIDATION_ERROR');
  }
  const { organizationId, userId } = payload;
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const { accounts, notices: rawNotices = [] } = await connector.exchange({ code });

  const connected = [];
  for (const a of accounts) {
    await saveAccount(organizationId, userId, a);
    connected.push({ platform: a.platform, name: a.accountName });
    console.log(`[socialAccount] ${a.platform} connected via ${connector.id}: "${a.accountName}" (${a.platformAccountId})`);
  }
  console.log(`[socialAccount] Connection complete. Connected: ${connected.map((c) => `${c.platform} (${c.name})`).join(', ') || 'nothing'}.`);

  // A notice is a string, or { message, skipIfConnected: 'instagram' } for one that no longer applies when the workspace already
  // has such an account connected (e.g. "no Instagram is linked to your Page" is not worth saying if Instagram was added directly).
  const notices = [];
  for (const n of rawNotices) {
    if (typeof n === 'string') { notices.push(n); continue; }
    if (n.skipIfConnected) {
      const already = await SocialAccount.count({ where: { organizationId, platform: n.skipIfConnected, status: { [Op.in]: ['connected', 'paused'] } } });
      if (already > 0) continue;
    }
    notices.push(n.message);
  }
  return { organizationId, connected, notices };
};

// Renews logins that expire and can be renewed (Instagram direct login: ~60 days). Run by the token-refresh job. A login that
// has already expired cannot be renewed and is marked "expired", so the screen asks the person to reconnect.
const REFRESH_WITHIN_MS = 10 * 24 * 60 * 60 * 1000;
const refreshExpiringTokens = async ({ now = new Date() } = {}) => {
  const out = { refreshed: 0, expired: 0, failed: 0 };
  const candidates = await SocialAccount.unscoped().findAll({
    where: { status: { [Op.in]: ['connected', 'paused'] }, tokenExpiresAt: { [Op.lte]: new Date(now.getTime() + REFRESH_WITHIN_MS) } },
  });
  for (const account of candidates) {
    const connector = connectors.list().find((c) => c.connectionMethod === account.connectionMethod && typeof c.refresh === 'function');
    if (!connector) continue;
    if (account.tokenExpiresAt && new Date(account.tokenExpiresAt) <= now) {
      await account.update({ status: 'expired' });
      out.expired += 1;
      continue;
    }
    try {
      const renewed = await connector.refresh(account, decrypt(account.accessToken));
      await account.update({ accessToken: encrypt(renewed.accessToken), tokenExpiresAt: renewed.tokenExpiresAt });
      out.refreshed += 1;
    } catch (err) {
      logHttpError(`[socialAccount] token refresh failed for account ${account.id} (${account.platform}):`, err);
      // The person removed the app's access (or the login is otherwise dead): renewing will never work, so say so on the screen
      // instead of retrying every few hours until it runs out. Any other failure (Meta down, a network blip) is retried next run.
      if (isMetaRevokedTokenError(err)) await account.update({ status: 'revoked' });
      out.failed += 1;
    }
  }
  return out;
};

const listAccounts = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const accounts = await SocialAccount.findAll({ where: { organizationId }, order: [['createdAt', 'DESC']] });

  const withFollowerCounts = await Promise.all(
    accounts.map(async (account) => {
      const latest = await SocialAccountSnapshot.findOne({
        where: { socialAccountId: account.id },
        order: [['capturedAt', 'DESC']],
      });
      const plain = account.toJSON();
      // which connect option reconnects this account (a directly connected Instagram account reconnects with Instagram)
      const connector = connectors.list().find((c) => c.connectionMethod === account.connectionMethod);
      plain.providerId = connector ? connector.id : 'meta';
      plain.followerCount = latest ? latest.followerCount : null;
      plain.followerCountAsOf = latest ? latest.capturedAt : null;
      return plain;
    })
  );
  return withFollowerCounts;
};

const pauseAccount = async (organizationId, userId, accountId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const account = await SocialAccount.findOne({ where: { id: accountId, organizationId } });
  if (!account) throw new AppError('Connected account not found.', 404, 'NOT_FOUND');
  await account.update({ status: 'paused' });
  return account;
};

const resumeAccount = async (organizationId, userId, accountId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const account = await SocialAccount.findOne({ where: { id: accountId, organizationId } });
  if (!account) throw new AppError('Connected account not found.', 404, 'NOT_FOUND');
  await account.update({ status: 'connected' });
  return account;
};

const disconnectAccount = async (organizationId, userId, accountId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const account = await SocialAccount.findOne({ where: { id: accountId, organizationId } });
  if (!account) throw new AppError('Connected account not found.', 404, 'NOT_FOUND');
  await account.destroy();
};

module.exports = { listProviders, buildAuthUrl, handleCallback, refreshExpiringTokens, listAccounts, pauseAccount, resumeAccount, disconnectAccount };
