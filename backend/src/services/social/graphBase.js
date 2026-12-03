const env = require('../../config/env');

// Which Graph host an account talks to.
//  - Accounts connected through Facebook Login (every Facebook Page, and an Instagram account linked to a Page) use graph.facebook.com.
//  - An Instagram account connected directly ("Instagram Login", no Facebook Page) holds an Instagram token, which only works on
//    graph.instagram.com. The paths after the host (/{id}/media, /media_publish, /conversations ...) are the same on both.
// Read at call time so a version change in config is picked up without a restart of anything that cached it.
const FACEBOOK_LOGIN = 'facebook_login';
const INSTAGRAM_LOGIN = 'instagram_login';

const graphBaseFor = (account) => {
  const host = account && account.connectionMethod === INSTAGRAM_LOGIN ? 'graph.instagram.com' : 'graph.facebook.com';
  return `https://${host}/${env.meta.graphApiVersion}`;
};

module.exports = { graphBaseFor, FACEBOOK_LOGIN, INSTAGRAM_LOGIN };
