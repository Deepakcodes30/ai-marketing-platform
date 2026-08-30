const env = require('../../config/env');

const providers = {
  google: require('./google.provider'),
};

const activeProvider = providers[env.tts.provider] || providers.google;

module.exports = activeProvider;
