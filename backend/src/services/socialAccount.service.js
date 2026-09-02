const crypto = require('crypto');
const axios = require('axios');
const { SocialAccount, SocialAccountSnapshot } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { encrypt, decrypt } = require('../utils/tokenEncryption.util');
const env = require('../config/env');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const STATE_MAX_AGE_MS = 10 * 60 * 1000; // 10 minutes
const GRAPH_BASE = `https://graph.facebook.com/${env.meta.graphApiVersion}`;

// Signs organizationId+userId+a timestamp into the OAuth "state" param, so
// the callback (which Meta calls, not us) knows which workspace initiated
// this and can't be forged or replayed after 10 minutes.
const signState = (payload) => {
  const json = JSON.stringify({ ...payload, timestamp: Date.now() });
  const b64 = Buffer.from(json).toString('base64url');
  const hmac = crypto.createHmac('sha256', env.jwt.accessSecret).update(b64).digest('base64url');
  return `${b64}.${hmac}`;
};

const verifyState = (state) => {
  const [b64, hmac] = (state || '').split('.');
  if (!b64 || !hmac) throw new AppError('Invalid or missing state parameter.', 400, 'VALIDATION_ERROR');

  const expectedHmac = crypto.createHmac('sha256', env.jwt.accessSecret).update(b64).digest('base64url');
  if (hmac !== expectedHmac) throw new AppError('Invalid state signature.', 400, 'VALIDATION_ERROR');

  const payload = JSON.parse(Buffer.from(b64, 'base64url').toString());
  if (Date.now() - payload.timestamp > STATE_MAX_AGE_MS) {
    throw new AppError('This connection attempt expired. Please try connecting again.', 400, 'VALIDATION_ERROR');
  }
  return payload;
};

// Step 1 of OAuth: build the URL to redirect the browser to. Untested
// against Meta's real dialog - the endpoint shape and scopes are accurate
// per Meta's documented OAuth flow, but this sandbox has no route to
// facebook.com to confirm, and OAuth fundamentally needs a human
// completing a real consent screen anyway.
const buildAuthUrl = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  if (!env.meta.appId) {
    throw new AppError(
      'Meta App ID is not configured. Set META_APP_ID (and META_APP_SECRET) in your .env once you have a Meta Developer App.',
      500,
      'CONFIGURATION_ERROR'
    );
  }

  const state = signState({ organizationId, userId });
  const scopes = [
    'pages_show_list',
    'pages_read_engagement',
    'pages_manage_posts', // required to actually publish to a Facebook Page, not just read it
    'pages_read_user_content', // required to read comments on Facebook posts (Step 28)
    'pages_messaging', // required to read Facebook Messenger conversations (Step 28)
    'instagram_basic',
    'instagram_content_publish', // required to actually publish to Instagram - confirmed missing by a real Meta error
    'instagram_manage_comments', // required to read comments on Instagram media (Step 28)
    'instagram_manage_messages', // required to read Instagram Direct conversations (Step 28)
    'business_management',
  ];

  const params = new URLSearchParams({
    client_id: env.meta.appId,
    redirect_uri: env.meta.redirectUri,
    scope: scopes.join(','),
    state,
    response_type: 'code',
    // Without this, Meta silently reuses a previous grant and skips
    // re-prompting for newly added permissions if the person already
    // approved the app once before - the exact reason a scope change
    // doesn't take effect just by reconnecting, unless this is set.
    auth_type: 'rerequest',
  });

  return `https://www.facebook.com/${env.meta.graphApiVersion}/dialog/oauth?${params.toString()}`;
};

// Step 2: Meta redirects back here with a code. Exchange it for tokens,
// discover connected Pages and any linked Instagram Business accounts,
// and store them. This is the genuinely unverified core of this feature -
// every request shape below is accurate per Meta's Graph API docs, but
// none of it has been exercised against a real App/token from this
// environment.
const handleCallback = async (code, state) => {
  const { organizationId, userId } = verifyState(state);

  // 1. Exchange the authorization code for a short-lived user access token.
  const tokenResponse = await axios.get(`${GRAPH_BASE}/oauth/access_token`, {
    params: {
      client_id: env.meta.appId,
      redirect_uri: env.meta.redirectUri,
      client_secret: env.meta.appSecret,
      code,
    },
  });
  const shortLivedToken = tokenResponse.data.access_token;

  // 2. Exchange for a long-lived user token (~60 days).
  const longLivedResponse = await axios.get(`${GRAPH_BASE}/oauth/access_token`, {
    params: {
      grant_type: 'fb_exchange_token',
      client_id: env.meta.appId,
      client_secret: env.meta.appSecret,
      fb_exchange_token: shortLivedToken,
    },
  });
  const longLivedToken = longLivedResponse.data.access_token;
  const expiresInSeconds = longLivedResponse.data.expires_in;
  const tokenExpiresAt = expiresInSeconds ? new Date(Date.now() + expiresInSeconds * 1000) : null;

  // 3. Fetch the Pages this user manages - each comes with its own Page
  // access token, which is what's actually used for Page/Instagram calls,
  // not the user token above.
  const pagesResponse = await axios.get(`${GRAPH_BASE}/me/accounts`, {
    params: { access_token: longLivedToken },
  });
  const pages = pagesResponse.data.data || [];

  if (pages.length === 0) {
    throw new AppError(
      'No Facebook Pages found for this account. A Facebook Page (not just a personal profile) is required to connect.',
      400,
      'VALIDATION_ERROR'
    );
  }

  const connected = [];

  for (const page of pages) {
    // Facebook Page
    const [fbAccount] = await SocialAccount.unscoped().findOrCreate({
      where: { organizationId, platform: 'facebook', platformAccountId: page.id },
      defaults: {
        organizationId,
        platform: 'facebook',
        platformAccountId: page.id,
        accountName: page.name,
        accessToken: encrypt(page.access_token),
        tokenExpiresAt,
        connectedByUserId: userId,
        status: 'connected',
      },
    });
    await fbAccount.update({
      accountName: page.name,
      accessToken: encrypt(page.access_token),
      tokenExpiresAt,
      status: 'connected',
    });
    connected.push({ platform: 'facebook', name: page.name });

    console.log(`[socialAccount] Page connected: "${page.name}" (${page.id})`);

    // Linked Instagram Business/Creator account, if any.
    const pageDetail = await axios.get(`${GRAPH_BASE}/${page.id}`, {
      params: { fields: 'instagram_business_account', access_token: page.access_token },
    });
    const igAccountId = pageDetail.data.instagram_business_account?.id;
    if (!igAccountId) {
      console.log(
        `[socialAccount] No Instagram Business/Creator account linked to "${page.name}" - ` +
          'this is set on Instagram\'s own side (Settings > Account > Linked accounts), not something this app controls.'
      );
    }
    if (igAccountId) {
      const igDetail = await axios.get(`${GRAPH_BASE}/${igAccountId}`, {
        params: { fields: 'username,profile_picture_url', access_token: page.access_token },
      });

      const [igAccount] = await SocialAccount.unscoped().findOrCreate({
        where: { organizationId, platform: 'instagram', platformAccountId: igAccountId },
        defaults: {
          organizationId,
          platform: 'instagram',
          platformAccountId: igAccountId,
          accountName: igDetail.data.username,
          profilePictureUrl: igDetail.data.profile_picture_url,
          // Instagram Graph API calls are authenticated via the linked
          // Page's token - there is no separate IG-specific token.
          accessToken: encrypt(page.access_token),
          tokenExpiresAt,
          connectedByUserId: userId,
          status: 'connected',
        },
      });
      await igAccount.update({
        accountName: igDetail.data.username,
        profilePictureUrl: igDetail.data.profile_picture_url,
        accessToken: encrypt(page.access_token),
        tokenExpiresAt,
        status: 'connected',
      });
      connected.push({ platform: 'instagram', name: igDetail.data.username });
    }
  }

  console.log(
    `[socialAccount] Connection complete. Connected: ${connected.map((c) => `${c.platform} (${c.name})`).join(', ') || 'nothing'}.`
  );
  return { organizationId, connected };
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

module.exports = { buildAuthUrl, handleCallback, listAccounts, pauseAccount, resumeAccount, disconnectAccount };
