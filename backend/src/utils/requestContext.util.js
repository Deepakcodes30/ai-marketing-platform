// A request id that follows the work, so one failure can be traced across log lines without logging what the request contained. HTTP requests get one
// from the middleware; scheduled jobs and anything else run through runWithRequestId. Code that runs outside both gets a fresh id per call.
//
// The same context also says WHO the work is for, so paid provider calls (AI text, images, video) can be attributed to a business without every call site
// passing an organization around: an HTTP request carries its `req` (the organization and user are read from it when the call happens), and a background job
// names the business it is working for with runAs().
const { AsyncLocalStorage } = require('async_hooks');
const crypto = require('crypto');

const storage = new AsyncLocalStorage();

const newId = (prefix = 'req') => `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
const runWithRequestId = (id, fn, extra = {}) => storage.run({ requestId: id, ...extra }, fn);
const getRequestId = () => (storage.getStore() || {}).requestId || newId('bg');

// Background work for one business: runAs({ organizationId, job }, () => ...). Nested inside a request or job id, it keeps that id.
const runAs = (who, fn) => {
  const current = storage.getStore() || {};
  return storage.run({ ...current, ...(who.actionKey ? { actionKey: who.actionKey } : {}), requestId: current.requestId || newId('bg'), actingFor: { organizationId: who.organizationId == null ? null : Number(who.organizationId), job: who.job || null, userId: who.userId == null ? null : Number(who.userId) } }, fn);
};

// Background work that was STARTED by a request but must outlive it (a batch that keeps generating after its request has answered): it takes nothing from that request - not
// its id, not its route, not its credit hold - and is attributed to the business and the person it is for.
const runDetached = (who, fn) => storage.exit(() => runAs({ ...who, job: who.job || 'background' }, fn));

// The URL a router was mounted at can contain real ids (a router mounted under /organizations/:organizationId); the route is recorded as a PATTERN, so one
// action is one row in the report however many businesses use it.
const patternOf = (baseUrl, params) => {
  const byValue = new Map(Object.entries(params || {}).map(([k, v]) => [String(v), k]));
  return baseUrl.split('/').map((seg) => (byValue.has(seg) ? `:${byValue.get(seg)}` : seg)).join('/');
};

// Who the current work is for, read at the moment a paid call is made.
const getActor = () => {
  const store = storage.getStore() || {};
  const req = store.req;
  if (req) {
    const org = Number(req.params && req.params.organizationId);
    return {
      source: 'request',
      organizationId: Number.isInteger(org) && org > 0 ? org : null,
      userId: (req.user && Number.isInteger(req.user.id)) ? req.user.id : null,
      route: `${req.method} ${patternOf(req.baseUrl || '', req.params)}${(req.route && req.route.path) || ''}`.slice(0, 160),
      job: null,
      actionKey: req.creditAction || null,
    };
  }
  const who = store.actingFor || {};
  return { source: 'system', organizationId: who.organizationId == null ? null : who.organizationId, userId: who.userId == null ? null : who.userId, route: null, job: who.job || null, actionKey: store.actionKey || null };
};

// the HTTP request the current work belongs to, or null for background work
const getRequest = () => (storage.getStore() || {}).req || null;

// The fingerprint of the Business Brain text most recently built for the current request or job (see services/businessBrain.service). It rides along in the same
// context, so the call that follows can record it without any call site passing it. Outside a request or job there is nowhere to keep it and it is simply not set.
const setContextFingerprint = (fingerprint) => {
  const store = storage.getStore();
  if (store) store.contextFingerprint = fingerprint;
};
const getContextFingerprint = () => (storage.getStore() || {}).contextFingerprint || null;

module.exports = { runWithRequestId, getRequestId, newId, runAs, runDetached, getActor, getRequest, setContextFingerprint, getContextFingerprint };
