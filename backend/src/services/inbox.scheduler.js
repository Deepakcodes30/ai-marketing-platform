const { syncAllAccounts } = require('./inbox.service');
const { startScheduler } = require('./schedulerRunner.service');

const POLL_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes - inbox items are less time-critical than scheduled posts

const runSync = async () => {
  try {
    const count = await syncAllAccounts();
    if (count > 0) console.log(`[inbox.scheduler] synced ${count} new item(s)`);
  } catch (err) {
    console.error('[inbox.scheduler] sync run failed:', err.message);
  }
};

// Called once from server.js at startup. Same simple setInterval pattern
// as the auto-publish poller - proportionate to this app's current
// single-instance scale, not a real job queue.
const startInboxScheduler = () => {
  console.log(`[inbox.scheduler] starting inbox sync poller (every ${POLL_INTERVAL_MS / 1000}s)`);
  return startScheduler({ name: 'inbox.sync', intervalMs: POLL_INTERVAL_MS, run: runSync });
};

module.exports = { startInboxScheduler, runSync };
