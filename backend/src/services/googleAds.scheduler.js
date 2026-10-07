const { syncAllAdAccounts } = require('./googleAds.service');
const { startScheduler } = require('./schedulerRunner.service');

const POLL_INTERVAL_MS = 30 * 60 * 1000; // same cadence as Meta's sync, for consistency

const runSync = async () => {
  try {
    const count = await syncAllAdAccounts();
    if (count > 0) console.log(`[googleAds.scheduler] synced ${count} ad account(s)`);
  } catch (err) {
    console.error('[googleAds.scheduler] sync run failed:', err.message);
  }
};

const startGoogleAdsScheduler = () => {
  console.log(`[googleAds.scheduler] starting ad account sync poller (every ${POLL_INTERVAL_MS / 1000 / 60}min)`);
  return startScheduler({ name: 'googleAds.sync', intervalMs: POLL_INTERVAL_MS, run: runSync });
};

module.exports = { startGoogleAdsScheduler, runSync };
