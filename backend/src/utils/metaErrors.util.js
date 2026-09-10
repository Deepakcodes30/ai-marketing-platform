// Meta's real, stable error code for an invalid or expired access token
// (OAuthException, code 190) - a genuine, permanent failure requiring
// reconnection, not a transient network blip or temporary API error.
// Every Meta-facing service (Ads sync, organic post publishing, Inbox
// sync) hits this same real failure mode against the same underlying
// access token, so this lives in one place rather than being redefined
// separately in each one.
const isMetaRevokedTokenError = (err) => err.response?.data?.error?.code === 190;

module.exports = { isMetaRevokedTokenError };
