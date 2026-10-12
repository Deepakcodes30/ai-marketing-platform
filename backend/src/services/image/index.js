const env = require('../../config/env');

const providers = {
  gemini: require('./gemini.provider'),
};

// Every caller (creativeGeneration.service.js, and whatever image feature
// comes next) only ever imports from here — never from a specific provider
// file. Adding a new provider (DALL-E, Stability AI) later means adding one
// file here and one line to this map, not touching any calling code.
const activeProvider = providers[env.image.provider] || providers.gemini;

const { guardProviderCall } = require('../../utils/aiLog.util');

// Same guard as the text provider: a failure is logged as shape only and rethrown without the provider's request/response text (which can include the
// prompt and the reference photos' data).
const generateImage = (options) => guardProviderCall(
  { kind: 'image', provider: env.image.provider, model: env.image.model, operation: options && options.operation, promptChars: String((options && options.prompt) || '').length },
  (report) => activeProvider.generateImage(options, { onUsage: report })
);

// What the active provider can do, so callers plan around it instead of assuming (e.g. the carousel's master picture picks its grid from these ratios).
const capabilities = activeProvider.capabilities || { exactAspectRatios: [], nativeLongEdge: 1024 };

module.exports = { generateImage, capabilities };
