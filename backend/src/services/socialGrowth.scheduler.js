const { captureSnapshotsForAllAccounts } = require('./socialGrowth.service');

const CHECK_INTERVAL_MS = 60 * 60 * 1000; // check hourly, but hasSnapshotToday means only one real capture per account per day

const runCapture = async () => {
  try {
    const count = await captureSnapshotsForAllAccounts();
    if (count > 0) console.log(`[socialGrowth.scheduler] captured ${count} follower snapshot(s)`);
  } catch (err) {
    console.error('[socialGrowth.scheduler] capture run failed:', err.message);
  }
};

// Called once from server.js at startup. Checking hourly rather than once
// daily on a fixed clock means a server restart won't cause today's
// snapshot to be missed entirely - the idempotency check in the service
// (hasSnapshotToday) is what actually enforces "once per day", not the
// interval itself.
const startSocialGrowthScheduler = () => {
  console.log(`[socialGrowth.scheduler] starting follower snapshot poller (checks every ${CHECK_INTERVAL_MS / 1000 / 60}min, captures once per account per day)`);
  runCapture(); // capture on startup too, so a fresh connection doesn't wait up to an hour for its first snapshot
  setInterval(runCapture, CHECK_INTERVAL_MS);
};

module.exports = { startSocialGrowthScheduler, runCapture };
