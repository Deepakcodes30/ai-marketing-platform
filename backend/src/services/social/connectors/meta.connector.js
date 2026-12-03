const axios = require('axios');
const env = require('../../../config/env');
const AppError = require('../../../errors/AppError');
const { graphBaseFor, FACEBOOK_LOGIN } = require('../graphBase');

// Facebook Login: connects the Facebook Pages a person manages and, for each Page, the Instagram Business/Creator account linked
// to it. Moved here unchanged from socialAccount.service.js, except that it now RETURNS the accounts it found (the service stores
// them) and says so out loud when no Instagram account is linked to any Page.
const SCOPES = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_posts', // required to actually publish to a Facebook Page, not just read it
  'pages_read_user_content', // required to read comments on Facebook posts
  'pages_messaging', // required to read Facebook Messenger conversations
  'instagram_basic',
  'instagram_content_publish', // required to actually publish to Instagram
  'instagram_manage_comments', // required to read comments on Instagram media
  'instagram_manage_messages', // required to read Instagram Direct conversations
  'business_management',
];

const GRAPH = () => graphBaseFor(null);

const authUrl = (state) => {
  const params = new URLSearchParams({
    client_id: env.meta.appId,
    redirect_uri: env.meta.redirectUri,
    scope: SCOPES.join(','),
    state,
    response_type: 'code',
    // Without this, Meta silently reuses a previous grant and skips re-prompting for newly added permissions if the person
    // already approved the app once before.
    auth_type: 'rerequest',
  });
  return `https://www.facebook.com/${env.meta.graphApiVersion}/dialog/oauth?${params.toString()}`;
};

const exchange = async ({ code }) => {
  // 1. The authorization code -> a short-lived user access token.
  const tokenResponse = await axios.get(`${GRAPH()}/oauth/access_token`, {
    params: { client_id: env.meta.appId, redirect_uri: env.meta.redirectUri, client_secret: env.meta.appSecret, code },
  });
  // 2. -> a long-lived user token (~60 days).
  const longLivedResponse = await axios.get(`${GRAPH()}/oauth/access_token`, {
    params: {
      grant_type: 'fb_exchange_token',
      client_id: env.meta.appId,
      client_secret: env.meta.appSecret,
      fb_exchange_token: tokenResponse.data.access_token,
    },
  });
  const longLivedToken = longLivedResponse.data.access_token;
  const expiresInSeconds = longLivedResponse.data.expires_in;
  const tokenExpiresAt = expiresInSeconds ? new Date(Date.now() + expiresInSeconds * 1000) : null;

  // 3. The Pages this person manages. Each comes with its own Page access token, which is what Page and Instagram calls use.
  const pagesResponse = await axios.get(`${GRAPH()}/me/accounts`, { params: { access_token: longLivedToken } });
  const pages = pagesResponse.data.data || [];
  if (pages.length === 0) {
    throw new AppError(
      'No Facebook Pages found for this account. A Facebook Page (not just a personal profile) is required to connect here. ' +
        'To connect an Instagram Business or Creator account without a Facebook Page, use "Connect Instagram" instead.',
      400,
      'VALIDATION_ERROR'
    );
  }

  const accounts = [];
  let instagramFound = 0;
  for (const page of pages) {
    accounts.push({
      platform: 'facebook',
      platformAccountId: page.id,
      accountName: page.name,
      accessToken: page.access_token,
      tokenExpiresAt,
      connectionMethod: FACEBOOK_LOGIN,
    });

    // The linked Instagram Business/Creator account, if any.
    const pageDetail = await axios.get(`${GRAPH()}/${page.id}`, {
      params: { fields: 'instagram_business_account', access_token: page.access_token },
    });
    const igAccountId = pageDetail.data.instagram_business_account?.id;
    if (!igAccountId) continue;

    const igDetail = await axios.get(`${GRAPH()}/${igAccountId}`, {
      params: { fields: 'username,profile_picture_url', access_token: page.access_token },
    });
    instagramFound += 1;
    accounts.push({
      platform: 'instagram',
      platformAccountId: igAccountId,
      accountName: igDetail.data.username,
      profilePictureUrl: igDetail.data.profile_picture_url,
      // Instagram calls made through a Page use that Page's token; there is no separate Instagram token on this route.
      accessToken: page.access_token,
      tokenExpiresAt,
      connectionMethod: FACEBOOK_LOGIN,
    });
  }

  const notices = [];
  if (instagramFound === 0) {
    const instagramReady = !!(env.meta.instagramLogin && env.meta.instagramLogin.appId);
    notices.push({
      skipIfConnected: 'instagram',
      message:
        'Your Facebook Page was connected, but no Instagram account is linked to it, so Instagram was not added. ' +
        (instagramReady
          ? 'Either link your Instagram Business or Creator account to the Page (Instagram: Settings > Account > Linked accounts), or use "Connect Instagram" to add it directly.'
          : 'Link your Instagram Business or Creator account to the Page (Instagram: Settings > Account > Linked accounts), then connect again.'),
    });
  }
  return { accounts, notices };
};

module.exports = {
  id: 'meta',
  connectionMethod: FACEBOOK_LOGIN,
  label: 'Facebook Pages',
  description: 'Connect your Facebook Pages. An Instagram account linked to a Page comes along automatically.',
  requirements: 'You need to manage a Facebook Page.',
  platforms: ['facebook', 'instagram'],
  isConfigured: () => !!(env.meta.appId && env.meta.appSecret),
  authUrl,
  exchange,
};
