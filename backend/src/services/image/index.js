const env = require('../../config/env');

const providers = {
  gemini: require('./gemini.provider'),
};

// Every caller (creativeGeneration.service.js, and whatever image feature
// comes next) only ever imports from here — never from a specific provider
// file. Adding a new provider (DALL-E, Stability AI) later means adding one
// file here and one line to this map, not touching any calling code.
const activeProvider = providers[env.image.provider] || providers.gemini;

module.exports = activeProvider;
