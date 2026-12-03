const axios = require('axios');
const env = require('../../../config/env');
const AppError = require('../../../errors/AppError');
const { INSTAGRAM_LOGIN } = require('../graphBase');

// "Instagram API with Instagram Login": connects an Instagram Business or Creator account DIRECTLY, with no Facebook Page.
// Endpoints and permission names are from Meta's Instagram Login documentation (Business Login for Instagram).
//   authorize   https://www.instagram.com/oauth/authorize
//   code        POST https://api.instagram.com/oauth/access_token   -> { data: [{ access_token, user_id, permissions }] }
//   long-lived  GET  https://graph.instagram.com/access_token?grant_type=ig_exchange_token  (~60 days)
//   refresh     GET  https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token (token at least 24h old, not expired)
// Meta only offers this for professional (Business or Creator) accounts; a personal Instagram profile cannot be connected by any
// official route.
const SCOPES = [
  'instagram_business_basic',
  'instagram_business_content_publish',
  'instagram_business_manage_comments',
  'instagram_business_manage_messages',
];
const PROFESSIONAL = new Set(['BUSINESS', 'MEDIA_CREATOR']);

const cfg = () => env.meta.instagramLogin || {};
const graph = () => `https://graph.instagram.com/${env.meta.graphApiVersion}`;

const authUrl = (state) => {
  const params = new URLSearchParams({
    client_id: cfg().appId,
    redirect_uri: cfg().redirectUri,
    response_type: 'code',
    scope: SCOPES.join(','),
    state,
    // Always show the Instagram login so a person with several accounts picks the right one.
    force_reauth: 'true',
  });
  return `https://www.instagram.com/oauth/authorize?${params.toString()}`;
};

const exchange = async ({ code }) => {
  // Meta appends "#_" to the code in the redirect; it is not part of the code.
  const cleanCode = String(code || '').replace(/#_$/, '');
  if (!cleanCode) throw new AppError('Instagram did not return an authorization code. Please try connecting again.', 400, 'VALIDATION_ERROR');

  // 1. code -> short-lived token (the endpoint wants a form body).
  const form = new URLSearchParams({
    client_id: cfg().appId,
    client_secret: cfg().appSecret,
    grant_type: 'authorization_code',
    redirect_uri: cfg().redirectUri,
    code: cleanCode,
  });
  const shortResponse = await axios.post('https://api.instagram.com/oauth/access_token', form.toString(), {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  });
  // The response is { data: [ {...} ] } today; older shape was the object itself. Accept both.
  const shortBody = shortResponse.data && Array.isArray(shortResponse.data.data) ? shortResponse.data.data[0] : shortResponse.data;
  const shortToken = shortBody && shortBody.access_token;
  if (!shortToken) throw new AppError('Instagram did not return an access token. Please try connecting again.', 400, 'VALIDATION_ERROR');

  // 2. short-lived -> long-lived (about 60 days).
  const longResponse = await axios.get('https://graph.instagram.com/access_token', {
    params: { grant_type: 'ig_exchange_token', client_secret: cfg().appSecret, access_token: shortToken },
  });
  const accessToken = longResponse.data.access_token;
  const expiresIn = longResponse.data.expires_in;
  const tokenExpiresAt = expiresIn ? new Date(Date.now() + expiresIn * 1000) : null;

  // 3. Who is this? user_id is the Instagram professional account id (the id used in /{id}/media); id is an app-scoped id.
  const meResponse = await axios.get(`${graph()}/me`, {
    params: { fields: 'user_id,username,account_type,profile_picture_url', access_token: accessToken },
  });
  const me = meResponse.data || {};
  const accountType = me.account_type ? String(me.account_type).toUpperCase() : null;
  if (accountType && !PROFESSIONAL.has(accountType)) {
    throw new AppError(
      'This Instagram account is a personal account. Switch it to a Business or Creator account (Instagram: Settings > Account type and tools > Switch to professional account), then connect again.',
      400,
      'VALIDATION_ERROR'
    );
  }
  const platformAccountId = String(me.user_id || shortBody.user_id || me.id || '');
  if (!platformAccountId) throw new AppError('Instagram did not say which account this is. Please try connecting again.', 400, 'VALIDATION_ERROR');

  return {
    accounts: [
      {
        platform: 'instagram',
        platformAccountId,
        accountName: me.username || null,
        profilePictureUrl: me.profile_picture_url || null,
        accessToken,
        tokenExpiresAt,
        connectionMethod: INSTAGRAM_LOGIN,
        metadata: { accountType },
      },
    ],
    notices: [],
  };
};

// Long-lived Instagram tokens last about 60 days and are renewed with themselves. Called by the token-refresh job.
const refresh = async (account, accessToken) => {
  const response = await axios.get('https://graph.instagram.com/refresh_access_token', {
    params: { grant_type: 'ig_refresh_token', access_token: accessToken },
  });
  const expiresIn = response.data.expires_in;
  return { accessToken: response.data.access_token, tokenExpiresAt: expiresIn ? new Date(Date.now() + expiresIn * 1000) : null };
};

module.exports = {
  id: 'instagram',
  connectionMethod: INSTAGRAM_LOGIN,
  label: 'Instagram',
  description: 'Connect an Instagram Business or Creator account directly. No Facebook Page needed.',
  requirements: 'The account must be a Business or Creator account (a personal profile cannot be connected).',
  platforms: ['instagram'],
  isConfigured: () => !!(cfg().appId && cfg().appSecret),
  authUrl,
  exchange,
  refresh,
};
