// Every database column that holds a value written by utils/tokenEncryption.util.js. Key rotation (services/encryptionRotation.service.js) walks exactly this list,
// so a NEW encrypted column must be added here or it would be left on the old key. A test checks the list against the database's own column names.
module.exports = [
  { table: 'meta_ad_accounts', column: 'access_token' },
  { table: 'google_ad_accounts', column: 'refresh_token' },
  { table: 'social_accounts', column: 'access_token' },
  { table: 'social_accounts', column: 'refresh_token' },
  { table: 'store_connections', column: 'access_token' },
  { table: 'store_connections', column: 'refresh_token' },
  { table: 'ai_debug_captures', column: 'payload' },
  { table: 'admin_members', column: 'totp_secret' },
];
