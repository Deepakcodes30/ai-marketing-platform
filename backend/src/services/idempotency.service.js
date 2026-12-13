const { Op } = require('sequelize');
const { IdempotencyKey } = require('../models');
const AppError = require('../errors/AppError');

// A previous attempt still "pending" after this long almost certainly
// crashed before recording an outcome rather than still running - real
// approval flows (many sequential external API calls) can legitimately
// take up to a minute or so, so this is set generously above that.
const STALE_PENDING_MS = 5 * 60 * 1000;

const inProgressError = () =>
  new AppError('This operation is already being processed. Please wait a moment and try again.', 409, 'OPERATION_IN_PROGRESS');

// Decides who, if anyone, gets to run the operation for this key, using
// only the database's own atomicity - no transactions, no row locks:
//   1. Plain INSERT. The unique constraint guarantees exactly one
//      concurrent caller succeeds; everyone else gets a unique-violation.
//   2. Losers look at the existing row. Completed -> replay its result.
//      Failed, or pending-but-stale -> try to reclaim it with a single
//      conditional UPDATE; the affected-row count tells us if we won
//      (a second racer's WHERE no longer matches, so it gets 0).
//      Pending and recent -> genuinely in progress, reject.
const claimOperation = async (key) => {
  try {
    await IdempotencyKey.create({ key, status: 'pending' });
    return { alreadyDone: false };
  } catch (err) {
    if (err.name !== 'SequelizeUniqueConstraintError') throw err;
  }

  const existing = await IdempotencyKey.findOne({ where: { key } });
  if (!existing) {
    // Deleted between our failed insert and this read (e.g. cleanup) -
    // rare, and safest to treat as "someone else is handling it".
    throw inProgressError();
  }

  if (existing.status === 'completed') {
    return { alreadyDone: true, result: existing.result };
  }

  const staleCutoff = new Date(Date.now() - STALE_PENDING_MS);
  const [reclaimed] = await IdempotencyKey.update(
    { status: 'pending', result: null, errorMessage: null },
    {
      where: {
        key,
        [Op.or]: [{ status: 'failed' }, { status: 'pending', updatedAt: { [Op.lt]: staleCutoff } }],
      },
    }
  );
  if (reclaimed === 1) return { alreadyDone: false };

  // Didn't win a reclaim. Either still genuinely in progress, or it
  // completed in the instant since we read it - re-check before rejecting.
  const latest = await IdempotencyKey.findOne({ where: { key } });
  if (latest?.status === 'completed') return { alreadyDone: true, result: latest.result };
  throw inProgressError();
};

// NOT a guarantee for calls to another company's servers: if the remote side did the thing and the answer was lost (timeout, crash), this marks the operation failed (or leaves it
// pending until it is stale) and a retry will run it again. It stops simultaneous duplicates and replays a recorded success; anything whose repeat is harmful and visible (a public
// post) must also record its own "about to do it" note and check with the other side before retrying - see socialPost.service.
// Runs fn() at most once for a given, deterministic key - a retried or
// duplicated call for the same key returns the original real result
// instead of executing again. key must identify the specific logical
// operation (e.g. "meta-campaign-approve-123"), not a random value per
// attempt, or this provides no protection at all. fn()'s return value
// must be JSON-serializable, since it's cached and replayed as-is.
const runIdempotent = async (key, fn) => {
  const claim = await claimOperation(key);
  if (claim.alreadyDone) {
    return claim.result;
  }

  try {
    const result = await fn();
    await IdempotencyKey.update({ status: 'completed', result: result ?? null }, { where: { key } });
    return result;
  } catch (err) {
    await IdempotencyKey.update({ status: 'failed', errorMessage: err.message }, { where: { key } });
    throw err;
  }
};

module.exports = { runIdempotent };
