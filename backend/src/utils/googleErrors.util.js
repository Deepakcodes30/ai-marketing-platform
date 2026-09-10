// Google's standard OAuth error for a revoked or expired refresh token -
// a real, permanent failure requiring reconnection, not a transient
// network blip. Every Google-facing service that calls the Ads API
// against the same stored refresh token can hit this same real failure
// mode, so this lives in one place rather than being redefined per file.
const isGoogleRevokedTokenError = (err) => err.response?.data?.error === 'invalid_grant';

module.exports = { isGoogleRevokedTokenError };
