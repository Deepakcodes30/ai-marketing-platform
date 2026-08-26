const env = require('../../config/env');

const providers = {
  local: require('./local.storage'),
  cloudinary: require('./cloudinary.storage'),
};

// Every caller (brandProfile.service.js, and whatever needs file storage
// next) only ever imports from here — never from a specific provider file.
// Switching providers is one env var change, not a code change.
const activeProvider = providers[env.storage.provider] || providers.local;

module.exports = activeProvider;
