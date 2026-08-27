const env = require('../../config/env');

const providers = {
  anthropic: require('./anthropic.provider'),
  gemini: require('./gemini.provider'),
};

const activeProvider = providers[env.ai.provider] || providers.anthropic;

module.exports = activeProvider;
