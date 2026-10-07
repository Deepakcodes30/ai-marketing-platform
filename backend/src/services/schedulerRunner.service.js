// Runs a scheduled job so that, however many API or worker processes are running, it happens once per interval - and, for jobs that change real campaigns, so that a process
// that has lost its lease can no longer act.
//
//   startScheduler({ name, intervalMs, run })   every process may call this; only one wins each tick
//   run(ctx)  ctx.isHeld() / ctx.assertHeld()   long loops call assertHeld() before each consequential step
const os = require('os');
const crypto = require('crypto');
const lease = require('./schedulerLease.service');
const { runWithRequestId, newId } = require('../utils/requestContext.util');

const HOLDER = `${os.hostname()}:${process.pid}:${crypto.randomBytes(3).toString('hex')}`;
const DEFAULT_TTL_MS = 2 * 60 * 1000; // short on purpose: a heartbeat keeps a healthy long job alive, a dead process is replaced within ~2 minutes
const GAP_FRACTION = 0.8; // the next run may start once 80% of the interval has passed - tolerates timer drift between instances
const timers = new Set();
const inFlight = new Set();
let shuttingDown = false;

class LeaseLostError extends Error {
  constructor(name) {
    super(`Lost the lease for scheduled job "${name}" - stopping so another process can take over.`);
    this.code = 'LEASE_LOST';
  }
}

const runExclusive = async (name, run, { ttlMs = DEFAULT_TTL_MS, minGapMs = 0, holder = HOLDER, heartbeatMs = Math.floor(ttlMs / 4) } = {}) => {
  if (shuttingDown) return { skipped: 'shutting down' };
  const got = await lease.acquire(name, holder, { ttlMs, minGapMs });
  if (!got) return { skipped: 'held elsewhere or ran recently' };

  let held = true;
  const ctx = {
    name,
    token: got.token,
    isHeld: () => held,
    assertHeld: () => { if (!held) throw new LeaseLostError(name); },
  };
  const beat = setInterval(async () => {
    try {
      if (!(await lease.renew(name, holder, got.token, ttlMs))) held = false;
    } catch (err) {
      // can't reach the database: assume the worst, because the lease will expire and someone else will run
      held = false;
    }
  }, heartbeatMs);

  const started = Date.now();
  const promise = (async () => {
    try {
      const result = await runWithRequestId(newId('job'), () => run(ctx)); // one id for everything this run logs
      await lease.release(name, holder, got.token, { status: held ? 'ok' : 'failed', error: held ? null : 'lease was lost during the run', durationMs: Date.now() - started });
      return { ran: true, result, leaseLost: !held };
    } catch (err) {
      await lease.release(name, holder, got.token, { status: 'failed', error: err.message, durationMs: Date.now() - started }).catch(() => {});
      console.error(`[scheduler] job "${name}" failed:`, err.message);
      return { ran: true, error: err.message, leaseLost: !held };
    } finally {
      clearInterval(beat);
    }
  })();
  inFlight.add(promise);
  try { return await promise; } finally { inFlight.delete(promise); }
};

const startScheduler = ({ name, intervalMs, run, runOnStart = false, ttlMs }) => {
  const tick = () => runExclusive(name, run, { ttlMs, minGapMs: Math.floor(intervalMs * GAP_FRACTION) }).catch((err) => console.error(`[scheduler] tick for "${name}" failed:`, err.message));
  // a little jitter so identical instances started together don't all hit the database in the same millisecond
  const timer = setInterval(tick, intervalMs);
  timers.add(timer);
  if (runOnStart) setTimeout(tick, Math.floor(Math.random() * 2000));
  return () => { clearInterval(timer); timers.delete(timer); };
};

// Stops starting new runs and waits (up to waitMs) for running ones to finish, releasing their leases.
const shutdown = async (waitMs = 30000) => {
  shuttingDown = true;
  for (const t of timers) clearInterval(t);
  timers.clear();
  await Promise.race([Promise.allSettled([...inFlight]), new Promise((r) => setTimeout(r, waitMs))]);
};

module.exports = { runExclusive, startScheduler, shutdown, LeaseLostError, HOLDER, DEFAULT_TTL_MS };
