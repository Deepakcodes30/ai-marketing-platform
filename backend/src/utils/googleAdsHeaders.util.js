const env = require('../config/env');

// The one place Google Ads request headers are built (the sync, the campaign
// builder and the optimization executor all used to build their own copies).
// developer-token is sent only when configured: Google sunset developer tokens
// on 2026-09-09 and now ignores the header (a future major version will reject
// it), so sending it is harmless today and stopping is a config change, not a
// code change.
//
// login-customer-id: when a client account is reached THROUGH a manager (MCC)
// account, Google needs to be told which manager the login is acting through,
// otherwise it refuses the call. The manager's id is kept on the ad account row
// (loginCustomerId); accounts the person can open directly have none and send
// no such header, exactly as before.
const digitsOnly = (v) => String(v == null ? '' : v).replace(/\D/g, '');

const googleAdsHeaders = (accessToken, loginCustomerId) => {
  const login = digitsOnly(loginCustomerId);
  return {
    Authorization: `Bearer ${accessToken}`,
    ...(env.google.adsDeveloperToken ? { 'developer-token': env.google.adsDeveloperToken } : {}),
    ...(login ? { 'login-customer-id': login } : {}),
    'Content-Type': 'application/json',
  };
};

module.exports = { googleAdsHeaders, digitsOnly };
