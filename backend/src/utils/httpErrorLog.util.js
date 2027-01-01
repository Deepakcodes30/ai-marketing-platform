// Logging for failed calls to other services (Meta, Google, social platforms, OAuth) without writing what they sent back. The body of one of their error
// responses can hold ad account names, page and customer details, ids and sometimes echoed request data, and an axios error object carries the whole
// request too (headers with the access token, URL query strings with tokens). So a failure is described by its shape: which service, which call, the HTTP
// status, the service's own error code/type/trace id, and the client library's own one-line message with anything that looks like a token, email or URL path stripped out.
const util = require('util');
const { getRequestId } = require('./requestContext.util');

const SAFE_TOKEN = /^[A-Za-z0-9_.:\- ]{1,80}$/;
const safe = (v) => (typeof v === 'string' && SAFE_TOKEN.test(v) ? v : typeof v === 'number' && Number.isFinite(v) ? v : undefined);

// A message is useful ("Invalid parameter", "Quota exceeded") but the services sometimes echo what they were sent. Keep the sentence, drop anything that
// could be a credential or an identity.
const redactMessage = (message, max = 240) => {
  if (message === undefined || message === null) return undefined;
  let m = typeof message === 'string' ? message : (() => { try { return JSON.stringify(message); } catch { return String(message); } })();
  m = m
    .replace(/https?:\/\/([^\s/"')]+)[^\s"')]*/gi, 'https://$1/...')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(/\b(access_token|refresh_token|client_secret|developer[-_ ]?token|authorization|api[-_ ]?key|password|secret|token)(["']?\s*[:=]\s*["']?)[^\s&"',}]+/gi, '$1$2[redacted]')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim();
  return m.length > max ? `${m.slice(0, max)}...` : m;
};

const hostAndPath = (err) => {
  const cfg = (err && err.config) || {};
  try {
    const u = new URL(cfg.url || '', cfg.baseURL || 'http://unknown.invalid');
    return { service: u.hostname === 'unknown.invalid' ? undefined : u.hostname, path: u.pathname };
  } catch { return {}; }
};

// Pulls the error code/type/trace id out of the formats the platforms use, without ever returning the body itself. The platforms' free-text messages are
// deliberately NOT kept: they echo what they were sent (account and business names, people, phone numbers), and no pattern can tell a name from a word.
// The codes identify the problem precisely and are documented by each platform.
const apiErrorOf = (data) => {
  if (!data || typeof data !== 'object') return {};
  const first = Array.isArray(data) ? data.find((x) => x && x.error) || data[0] : data;
  if (!first || typeof first !== 'object') return {};
  const e = first.error;
  const out = {};
  if (typeof e === 'string') { // OAuth style: { error: 'invalid_grant', error_description }
    out.oauthError = safe(e);
    return out;
  }
  if (e && typeof e === 'object') {
    out.apiCode = safe(e.code);
    out.apiType = safe(e.type) || safe(e.status);
    out.apiSubcode = safe(e.error_subcode);
    out.traceId = safe(e.fbtrace_id);
    // Google Ads: details[].errors[].errorCode is { someError: 'SOME_ENUM' }
    const codes = [];
    for (const d of Array.isArray(e.details) ? e.details : []) {
      for (const item of Array.isArray(d && d.errors) ? d.errors : []) {
        for (const [k, v] of Object.entries((item && item.errorCode) || {})) if (safe(k) && safe(String(v))) codes.push(`${k}:${v}`);
      }
    }
    if (codes.length) out.googleErrorCodes = [...new Set(codes)].slice(0, 5);
  }
  return out;
};

const summarizeHttpError = (err) => {
  if (!err || typeof err !== 'object') return { errorType: 'Error' };
  const res = err.response;
  const out = {
    errorType: safe(err.name) || 'Error',
    code: safe(err.code),
    status: Number.isInteger(res && res.status) ? res.status : undefined,
    method: err.config && typeof err.config.method === 'string' ? err.config.method.toUpperCase() : undefined,
    ...hostAndPath(err),
    ...apiErrorOf(res && res.data),
  };
  // the client library's own message ("Request failed with status code 400", "timeout of 5000ms exceeded") describes the call, not the response
  out.message = redactMessage(err.message);
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
};

// logHttpError(what, err, ids?)
//   what: a fixed description written in the code, e.g. '[metaAds] sync failed for ad account 12'
//   ids:  optional extra identifiers of OUR records (numbers or plain tokens); anything else is dropped
const logHttpError = (what, err, ids = {}) => {
  const extra = {};
  for (const [k, v] of Object.entries(ids)) { const s = safe(typeof v === 'string' || typeof v === 'number' ? v : undefined); if (s !== undefined) extra[k] = s; }
  console.error(JSON.stringify({ event: 'http_error', requestId: getRequestId(), what: redactMessage(what, 160), ...summarizeHttpError(err), ...extra }));
};

// Anything that still prints an axios error directly (console.error(err), JSON.stringify(err), a framework's own error log) gets the summary instead of the
// request config and response body. Idempotent.
let installed = false;
const installAxiosErrorSanitizer = () => {
  if (installed) return;
  const { AxiosError } = require('axios');
  const summary = function summaryOf() { return summarizeHttpError(this); };
  AxiosError.prototype[util.inspect.custom] = function inspect() { return `[${this.name || 'AxiosError'}] ${JSON.stringify(summarizeHttpError(this))}`; };
  AxiosError.prototype.toJSON = summary;
  // The same for a database error: printed as it is, it shows the whole statement with its values (names, emails, captions).
  const { BaseError } = require('sequelize');
  BaseError.prototype[util.inspect.custom] = function inspectDatabaseError() {
    const where = String(this.stack || '').split('\n').filter((l) => /^\s+at /.test(l)).slice(0, 4).map((l) => l.trim());
    return `[${this.name}] ${JSON.stringify({ code: this.parent && this.parent.code, message: redactMessage(this.message), where })}`;
  };
  installed = true;
};
installAxiosErrorSanitizer();

module.exports = { logHttpError, summarizeHttpError, redactMessage, installAxiosErrorSanitizer };
