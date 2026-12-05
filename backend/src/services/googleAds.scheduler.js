const { syncAllAdAccounts } = require('./googleAds.service');
const { runAdsPipeline } = require('./adsAutomationPipeline');
const { startScheduler } = require('./schedulerRunner.service');

const POLL_INTERVAL_MS = 30 * 60 * 1000; // same cadence as Meta's sync, for consistency

const runSync = async (ctx) => {
  try {
    const count = await syncAllAdAccounts();
    if (count > 0) console.log(`[googleAds.scheduler] synced ${count} ad account(s)`);
  } catch (err) {
    console.error('[googleAds.scheduler] sync run failed:', err.message);
  }

  // detection -> recommendations -> opted-in automation, for Google campaigns, on freshly synced data (the same steps Meta has, run on Google's own tick)
  await runAdsPipeline({ platform: 'google', label: 'googleAds.scheduler', ctx });
};

const startGoogleAdsScheduler = () => {
  console.log(`[googleAds.scheduler] starting ad account sync poller and optimization (every ${POLL_INTERVAL_MS / 1000 / 60}min)`);
  return startScheduler({ name: 'googleAds.sync', intervalMs: POLL_INTERVAL_MS, run: runSync });
};

module.exports = { startGoogleAdsScheduler, runSync };
