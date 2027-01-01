const credits = require('../services/credit.service');
const { OrganizationMember } = require('../models');
const AppError = require('../errors/AppError');
const { getActor } = require('../utils/requestContext.util');
const { oneAtATime } = require('./oneAtATime.middleware');

// Usage: router.post('/:organizationId/hooks/generate', requireFeature('hooks'), aiRateLimiter, validate(schema), creditGate('hook_generate'), controller.generate)
// Put it LAST, right before the controller, so a request that is going to be refused anyway (not allowed, badly formed, rate limited) is never priced.
//
// Per business, by its billing mode:
//   off      - nothing happens.
//   shadow   - the action is tagged so its real provider cost can be compared with its price; nobody is charged and nothing is blocked.
//   enforce  - the price is taken BEFORE the action runs (402 INSUFFICIENT_CREDITS if there is not enough), kept if the response is a success, and given back otherwise.
//              The credits are settled exactly once, whatever happens to the response (an error, a thrown exception, a client that hung up).
// `quantity(req)` prices an action that does a variable amount of work (a batch of N items costs N units).
// `failedWhen(body)` - for an action whose controller answers HTTP 2xx with a body that says the work FAILED (e.g. a video row with status 'failed'): the hold is given back.
// In every mode, off included, the same request cannot run twice at the same moment (see oneAtATime).
const creditGate = (actionKey, options) => {
  const gate = charge(actionKey, options);
  return (req, res, next) => oneAtATime(req, res, (err) => (err ? next(err) : gate(req, res, next)));
};

const charge = (actionKey, { quantity, failedWhen } = {}) => async (req, res, next) => {
  try {
    const organizationId = Number(req.params.organizationId);
    if (!Number.isInteger(organizationId) || organizationId <= 0) return next();
    const mode = await credits.getMode(organizationId);
    if (mode === 'off') return next();
    req.creditAction = actionKey;
    if (mode !== 'enforce') return next();

    const unit = await credits.priceFor(organizationId, actionKey); // during a paid term: the lower of the cost at purchase and today's
    if (!unit) return next(); // an action with no price is free
    // Only a member can be charged; anyone else falls through to the controller, which refuses them (404) without touching the balance.
    const member = req.user && await OrganizationMember.findOne({ where: { organizationId, userId: req.user.id }, attributes: ['id'] });
    if (!member) return next();

    const units = quantity ? Math.max(1, Math.floor(Number(quantity(req)) || 1)) : 1;
    const amount = unit * units;
    const header = req.get('Idempotency-Key');
    const { hold, reused } = await credits.reserve({
      organizationId, actionKey, amount, userId: req.user.id, requestId: req.id || null,
      route: getActor().route,
      // a client that retries a request it never saw the answer to sends the same key and is not charged twice
      idempotencyKey: header ? `req:${organizationId}:${actionKey}:${req.user.id}:${String(header).slice(0, 80)}` : null, // scoped to business, action AND person
    });
    if (reused) {
      // Already paid for AND already run. Running it again would use the AI provider a second time for nothing, so it is refused; the first run's result is what the person asked for.
      if (hold.status === 'committed') throw new AppError('This request was already processed. Reload to see the result, or send a new request with a new Idempotency-Key.', 409, 'ALREADY_PROCESSED');
      throw new AppError('This request is already being processed. Please wait a moment.', 409, 'OPERATION_IN_PROGRESS');
    }

    res.setHeader('X-Credits-Charged', String(amount));
    req.creditHold = { id: hold.id, actionKey }; // long-running work ties itself to this hold (see videoGeneration)
    let settled = false;
    let body;
    if (failedWhen) {
      const json = res.json;
      res.json = function captureBody(b) { body = b; return json.call(this, b); };
    }
    const beat = setInterval(() => { credits.touch(hold.id).catch(() => {}); }, 5 * 60000); // tells the cleanup job this request is still working
    beat.unref();
    const end = res.end;
    res.end = function settleThenEnd(...args) {
      if (settled) return end.apply(this, args);
      settled = true;
      clearInterval(beat);
      // A provider job was accepted and its outcome is not known yet (timeout, crash after it started): the hold is neither kept nor given back here.
      // The job's own recovery settles it - kept if the work was delivered, given back if it failed or was abandoned - so slow work is never free and never charged twice.
      if (req.creditOp && req.creditOp.active) return end.apply(this, args);
      let failedBody = false;
      try { failedBody = !!(failedWhen && body && failedWhen(body)); } catch (e) { failedBody = false; }
      const ok = res.statusCode < 400 && !failedBody;
      (ok ? credits.commit(hold.id) : credits.release(hold.id, failedBody ? 'not completed (the work reported failure)' : `not completed (HTTP ${res.statusCode})`))
        .catch((err) => console.error(JSON.stringify({ event: 'credit_settle_failed', holdId: String(hold.id), errorType: err && err.name }))) // the sweeper gives the credits back
        .finally(() => end.apply(this, args));
      return this;
    };
    return next();
  } catch (err) {
    return next(err);
  }
};

// For an action that answers at once and does its work in the BACKGROUND (a content batch): the work takes its own credits, piece by piece, as each piece is made, so the request
// takes nothing. What it does here is check - in enforce mode - that the whole job can be paid for, and say "not enough credits" before anything starts.
// `quantity(req)`: how many priced pieces the job has.
// (No oneAtATime here: a batch and its posts are claimed in the database by the job itself.)
creditGate.preflight = (actionKey, { quantity } = {}) => async (req, res, next) => {
  try {
    const organizationId = Number(req.params.organizationId);
    if (!Number.isInteger(organizationId) || organizationId <= 0) return next();
    const mode = await credits.getMode(organizationId);
    if (mode === 'off') return next();
    req.creditAction = actionKey;
    if (mode !== 'enforce') return next();
    const unit = await credits.priceFor(organizationId, actionKey); // during a paid term: the lower of the cost at purchase and today's
    if (!unit) return next();
    const member = req.user && await OrganizationMember.findOne({ where: { organizationId, userId: req.user.id }, attributes: ['id'] });
    if (!member) return next(); // the controller refuses anyone else without touching the balance
    const units = quantity ? Math.max(1, Math.floor(Number(quantity(req)) || 1)) : 1;
    const { balance } = await credits.balance(organizationId);
    if (balance < unit * units) throw new AppError('You do not have enough credits for this.', 402, 'INSUFFICIENT_CREDITS', { required: unit * units, available: balance, action: actionKey });
    return next();
  } catch (err) {
    return next(err);
  }
};

module.exports = creditGate;
