const env = require('../config/env');

// The one place Google Ads request headers are built (the sync, the campaign
// builder and the optimization executor all used to build their own copies).
// developer-token is sent only when configured: Google sunset developer tokens
// on 2026-09-09 and now ignores the header (a future major version will reject
// it), so sending it is harmless today and stopping is a config change, not a
// code change.
const googleAdsHeaders = (accessToken) => ({
  Authorization: `Bearer ${accessToken}`,
  ...(env.google.adsDeveloperToken ? { 'developer-token': env.google.adsDeveloperToken } : {}),
  'Content-Type': 'application/json',
});

module.exports = { googleAdsHeaders };
