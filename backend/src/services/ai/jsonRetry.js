// One retry for a JSON reply that cannot be used.
//
// A call that asked for JSON (`json: true` or a `schema`) can still come back unusable: cut off mid-way, empty, wrapped in so much prose that no JSON can be cut
// out, or (with a schema) missing a key the rest of the code depends on. Enforced JSON makes this rare, but not impossible, and every caller would otherwise
// turn it into an error for the person. So the call is made once more, with a plain reminder and more room to finish, and only if that fails too does the
// caller see the failure it always handled.
//
// Pure: it is given the function that makes one call, so it is tested without a network and works the same for every provider.
const { parseAiJson } = require('../../utils/parseAiJson.util');

const RETRY_REMINDER = 'IMPORTANT: your previous reply could not be read. Reply again with ONE complete, valid JSON value in exactly the shape described, and nothing else: no prose, no markdown fences. If you are running long, write less text inside the fields; do not stop early.';
const RETRY_MAX_TOKENS_CAP = 16000; // above this a non-streaming request is refused by some SDKs; an original budget already larger is left as it was

const wantsJson = (options) => Boolean(options && (options.json || options.schema));

// Usable = it parses to an object or array and, when the schema's root is an object with required keys, every one of them is there.
const isUsable = (raw, schema) => {
  const parsed = parseAiJson(raw);
  if (!parsed) return false;
  if (schema && schema.type === 'object' && Array.isArray(schema.required) && schema.required.length) {
    if (Array.isArray(parsed)) return false;
    return schema.required.every((key) => parsed[key] !== undefined && parsed[key] !== null);
  }
  return true;
};

const retryOptions = (options) => {
  const original = options.maxTokens || 4096;
  return {
    ...options,
    prompt: `${options.prompt || ''}\n\n${RETRY_REMINDER}`,
    maxTokens: Math.max(original, Math.min(RETRY_MAX_TOKENS_CAP, Math.ceil(original * 1.5))),
  };
};

// call(options) -> raw text, one provider call (each is metered on its own). onRetry({ recovered, failed }) is told what the retry did, for a log line with no content.
const generateJsonText = async ({ options, call, onRetry }) => {
  const raw = await call(options);
  if (isUsable(raw, options.schema)) return raw;

  let again;
  try {
    again = await call(retryOptions(options));
  } catch (err) {
    // the first call did succeed, so hand it back and let the caller treat it as it always has; a retry that errors must not hide that
    if (onRetry) onRetry({ recovered: false, failed: true });
    return raw;
  }
  const recovered = isUsable(again, options.schema);
  if (onRetry) onRetry({ recovered, failed: false });
  if (recovered) return again;
  return parseAiJson(again) && !parseAiJson(raw) ? again : raw;
};

module.exports = { generateJsonText, wantsJson, isUsable, retryOptions, RETRY_REMINDER };
