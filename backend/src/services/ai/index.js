const env = require('../../config/env');
const { guardProviderCall, AiProviderError } = require('../../utils/aiLog.util');

const providers = {
  anthropic: require('./anthropic.provider'),
  gemini: require('./gemini.provider'),
};

const activeProvider = providers[env.ai.provider] || providers.anthropic;

// Every text-AI call goes through the guard: a failure is logged as shape only (type, status, ids, which feature asked) and rethrown as a typed
// AiProviderError that carries none of the provider's request or response text. Pass `operation` to name the caller explicitly; otherwise it is read from
// the call stack.
const generateText = (options) => guardProviderCall(
  { kind: 'text', provider: env.ai.provider, model: env.ai.model, operation: options && options.operation, promptChars: String((options && options.prompt) || '').length, maxTokens: options && options.maxTokens },
  (report) => activeProvider.generateText(options, { onUsage: report })
);

const capabilities = activeProvider.capabilities || { vision: false };

module.exports = { generateText, AiProviderError, capabilities };
