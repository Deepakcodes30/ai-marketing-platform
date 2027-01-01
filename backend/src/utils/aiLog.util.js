// Logging for AI failures that can never leak what the AI said. A model response can hold business strategy, customer details, product data, URLs and
// generated copy, and log files are copied, shipped and read by far more people than the database is. So a failure is described by its SHAPE only:
// who/what/where (request id, operation, provider, model), what went wrong (kind, error type, a structural hint) and how big it was (characters, bytes,
// a short fingerprint to spot repeats). The text itself is never written to logs. If someone explicitly turns on AI_DEBUG_CAPTURE, it goes to an encrypted,
// auto-expiring table instead (aiDebugCapture.service) and is read only with a script on the server.
const crypto = require('crypto');
const env = require('../config/env');
const { getRequestId, getActor } = require('./requestContext.util');

// What a failed parse looks like, described without quoting any of it.
const structureHints = (raw) => {
  if (typeof raw !== 'string') return { type: typeof raw };
  const text = raw.trim();
  if (!text) return { empty: true };
  const first = text[0];
  const last = text[text.length - 1];
  const opens = (text.match(/[{[]/g) || []).length;
  const closes = (text.match(/[}\]]/g) || []).length;
  return {
    startsWith: first === '{' ? 'object' : first === '[' ? 'array' : first === '`' ? 'code_fence' : /[A-Za-z]/.test(first) ? 'prose' : 'other',
    endsWith: last === '}' ? 'object' : last === ']' ? 'array' : last === '`' ? 'code_fence' : 'other',
    bracketsBalanced: opens === closes,
    // An unbalanced response that stops mid-structure is almost always one cut off by the token limit.
    likelyTruncated: opens > closes,
    hasCodeFence: text.includes('```'),
  };
};

const fingerprint = (raw) => (typeof raw === 'string' && raw ? crypto.createHash('sha256').update(raw).digest('hex').slice(0, 12) : null);

const SAFE_TOKEN = /^[A-Za-z0-9_.:-]{1,80}$/;
const safeToken = (value) => (typeof value === 'string' && SAFE_TOKEN.test(value) ? value : undefined);

const emit = (event) => {
  // one JSON line: easy to search and impossible to confuse with free text
  console.error(JSON.stringify(event));
};

// failure({ operation, kind, raw?, detail?, extra? })
//   kind: 'parse_failure' (not valid JSON) | 'invalid_shape' (valid, but not what was asked for) | 'incomplete' (cut off or blocked)
//   detail: a short fixed phrase written by the developer, never model output
//   extra: other NON-CONTENT facts (e.g. a host name); every value must already be safe to log
// Returns a promise only so tests can await the optional debug capture; callers do not need to.
const failure = ({ operation, kind, raw, detail, extra = {} }) => {
  const requestId = getRequestId();
  const event = {
    event: 'ai_failure',
    requestId,
    operation: safeToken(operation) || 'unknown',
    provider: env.ai.provider,
    model: env.ai.model,
    kind,
    ...(detail ? { detail: String(detail).slice(0, 120) } : {}),
    responseChars: typeof raw === 'string' ? raw.length : 0,
    responseBytes: typeof raw === 'string' ? Buffer.byteLength(raw, 'utf8') : 0,
    responseFingerprint: fingerprint(raw),
    structure: structureHints(raw),
    ...extra,
  };
  emit(event);

  if (env.ai.debugCapture && typeof raw === 'string' && raw) {
    // loaded lazily: it needs the database and the encryption key, which the log line must never depend on
    return require('../services/aiDebugCapture.service')
      .capture({ requestId, operation: event.operation, provider: event.provider, model: event.model, kind, raw })
      .catch((err) => { console.error(JSON.stringify({ event: 'ai_debug_capture_failed', requestId, errorType: err && err.name })); });
  }
  return Promise.resolve();
};

// A provider call that threw. Only the error's type, HTTP status and the provider's own request id are kept: SDK errors can carry request and response
// bodies, which means prompts and outputs.
const describeProviderError = (err) => {
  const status = Number.isInteger(err && err.status) ? err.status : Number.isInteger(err && err.response && err.response.status) ? err.response.status : undefined;
  const type = safeToken(err && err.error && err.error.type) || safeToken(err && err.code) || safeToken(err && err.name) || 'Error';
  const providerRequestId = safeToken(err && (err.requestID || err.request_id || (err.headers && (err.headers['request-id'] || err.headers['x-request-id']))));
  return { errorType: type, status, providerRequestId };
};

// Hostnames are fine to log; paths and query strings can hold tokens, names and ids.
const hostOf = (url) => { try { return new URL(url).hostname; } catch { return undefined; } };

// Which feature made a provider call, worked out from the call stack, so a provider log line says "customerLanguage" and not just a request id. Callers
// can also pass `operation` explicitly. (Async stack traces cover awaited calls, which is how every caller here uses the providers.)
const callerOperation = () => {
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 40;
  const stack = new Error().stack || '';
  Error.stackTraceLimit = limit;
  for (const line of stack.split('\n')) {
    const m = line.match(/[\\/]src[\\/](?:services|controllers|jobs)[\\/](?!ai[\\/]|image[\\/])([A-Za-z0-9_]+?)(?:\.service|\.controller|\.scheduler)?\.js/);
    if (m) return m[1];
  }
  return 'unknown';
};

// What callers see when a provider (text AI, image, video) fails. SDK errors carry request and response bodies (prompts, outputs, uploaded product photos'
// URLs), and callers log what they catch, so the provider's own error never leaves the wrapper: it is reduced to its type, HTTP status and the provider's
// request id. `cause` is deliberately not attached, because Node prints it.
class AiProviderError extends Error {
  constructor(message, details) {
    super(message);
    this.name = 'AiProviderError';
    Object.assign(this, details);
  }
}

// guardProviderCall({ kind, provider, model, operation?, promptChars?, maxTokens? }, fn)
// `fn` is called with a function, `report(usage)`, that a provider uses to say what the call consumed ({ inputTokens, outputTokens, cachedTokens, images, videos }).
// That is recorded (numbers only, in the background, never affecting the call) so the real cost of each kind of action is known; see services/metering.
const guardProviderCall = async (meta, fn) => {
  const startedAt = Date.now();
  const operation = safeToken(meta.operation) || callerOperation();
  const usage = {};
  const report = (u) => { if (u && typeof u === 'object') Object.assign(usage, u); };
  const meter = (status) => {
    try {
      require('../services/metering/aiMeter.service').record({ kind: meta.kind || 'text', provider: meta.provider, model: meta.model, operation, status, durationMs: Date.now() - startedAt, usage });
    } catch (err) { /* measurement must never affect the call */ }
  };
  // no paid call is made for a suspended business, whoever started the work. `settling` = recording a job the provider already did, which must still be booked.
  const { organizationId } = getActor();
  if (organizationId && !meta.settling) await require('../services/accountStatus.service').assertBusinessActive(organizationId);
  await require('../services/metering/aiMeter.service').assertSystemBudget(); // upkeep only; throws before any paid call is made
  try {
    const result = await fn(report);
    meter('ok');
    return result;
  } catch (err) {
    meter('error');
    const info = describeProviderError(err);
    const requestId = getRequestId();
    emit({
      event: 'ai_provider_error',
      requestId,
      kind: meta.kind || 'text',
      operation,
      provider: meta.provider,
      model: meta.model,
      errorType: info.errorType,
      status: info.status,
      providerRequestId: info.providerRequestId,
      durationMs: Date.now() - startedAt,
      ...(meta.promptChars !== undefined ? { promptChars: meta.promptChars } : {}),
      ...(meta.maxTokens !== undefined ? { maxTokens: meta.maxTokens } : {}),
    });
    // A provider may mark a message it wrote itself (no model or user text in it) as safe to pass on.
    const message = err && err.aiSafeMessage === true
      ? err.message
      : `The ${meta.provider} ${meta.kind || 'AI'} request failed (${info.errorType}${info.status ? `, HTTP ${info.status}` : ''}).`;
    throw new AiProviderError(message, { provider: meta.provider, model: meta.model, operation, requestId, ...info });
  }
};

module.exports = { failure, structureHints, fingerprint, describeProviderError, hostOf, emit, callerOperation, AiProviderError, guardProviderCall };
