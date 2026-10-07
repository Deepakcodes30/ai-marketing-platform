// A request id that follows the work, so one failure can be traced across log lines without logging what the request contained. HTTP requests get one
// from the middleware; scheduled jobs and anything else run through runWithRequestId. Code that runs outside both gets a fresh id per call.
const { AsyncLocalStorage } = require('async_hooks');
const crypto = require('crypto');

const storage = new AsyncLocalStorage();

const newId = (prefix = 'req') => `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
const runWithRequestId = (id, fn) => storage.run({ requestId: id }, fn);
const getRequestId = () => (storage.getStore() || {}).requestId || newId('bg');

module.exports = { runWithRequestId, getRequestId, newId };
