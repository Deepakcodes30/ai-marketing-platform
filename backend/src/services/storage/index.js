const env = require('../../config/env');

const providers = {
  local: require('./local.storage'),
  cloudinary: require('./cloudinary.storage'),
};

// Every caller (brandProfile.service.js, and whatever needs file storage
// next) only ever imports from here — never from a specific provider file.
// Switching providers is one env var change, not a code change.
const activeProvider = providers[env.storage.provider] || providers.local;

// Where a stored key lives, whichever provider is active now: files saved before a switch stay where they were.
activeProvider.providerOf = (key) => (String(key).startsWith('ai-marketing-platform/') ? providers.cloudinary : providers.local);

module.exports = activeProvider;
