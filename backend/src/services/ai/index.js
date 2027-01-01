const env = require('../../config/env');
const { guardProviderCall, AiProviderError, callerOperation, emit } = require('../../utils/aiLog.util');
const { generateJsonText, wantsJson } = require('./jsonRetry');

const providers = {
  anthropic: require('./anthropic.provider'),
  gemini: require('./gemini.provider'),
};

const activeProvider = providers[env.ai.provider] || providers.anthropic;

// Every text-AI call goes through the guard: a failure is logged as shape only (type, status, ids, which feature asked) and rethrown as a typed
// AiProviderError that carries none of the provider's request or response text. Pass `operation` to name the caller explicitly; otherwise it is read from
// the call stack.
const attempt = (options, operation) => guardProviderCall(
  { kind: 'text', provider: env.ai.provider, model: env.ai.model, operation, promptChars: String((options && options.prompt) || '').length, maxTokens: options && options.maxTokens },
  (report) => activeProvider.generateText(options, { onUsage: report })
);

// A call that asked for JSON (`json: true` or a `schema`) whose reply cannot be used is made once more (see jsonRetry.js). Each attempt is its own guarded, metered
// call, named after the same feature, so the cost report shows what the retry really cost. Plain-text calls are exactly one attempt, as before.
// `jsonRetry: false` is for a caller that asks again by itself (with a better instruction or more room): two layers of retries would turn one bad answer into four calls.
const generateText = async (options) => {
  if (!wantsJson(options) || options.jsonRetry === false) return attempt(options, options && options.operation);
  const operation = options.operation || callerOperation();
  return generateJsonText({
    options,
    call: (o) => attempt(o, operation),
    onRetry: (info) => emit({ event: 'ai_json_retry', operation, provider: env.ai.provider, model: env.ai.model, ...info }),
  });
};

const capabilities = activeProvider.capabilities || { vision: false };

module.exports = { generateText, AiProviderError, capabilities };
