const { syncAllAdAccounts } = require('./metaAds.service');

const POLL_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes - more time-sensitive than follower counts (spend/performance changes through the day), less urgent than the inbox

const runSync = async () => {
  try {
    const count = await syncAllAdAccounts();
    if (count > 0) console.log(`[metaAds.scheduler] synced ${count} ad account(s)`);
  } catch (err) {
    console.error('[metaAds.scheduler] sync run failed:', err.message);
  }
};

const startMetaAdsScheduler = () => {
  console.log(`[metaAds.scheduler] starting ad account sync poller (every ${POLL_INTERVAL_MS / 1000 / 60}min)`);
  setInterval(runSync, POLL_INTERVAL_MS);
};

module.exports = { startMetaAdsScheduler, runSync };
