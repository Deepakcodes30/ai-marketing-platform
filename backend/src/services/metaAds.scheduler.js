const { syncAllAdAccounts } = require('./metaAds.service');
const { runAdsPipeline } = require('./adsAutomationPipeline');
const { startScheduler } = require('./schedulerRunner.service');

const POLL_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes - more time-sensitive than follower counts (spend/performance changes through the day), less urgent than the inbox

const runSync = async (ctx) => {
  try {
    const count = await syncAllAdAccounts();
    if (count > 0) console.log(`[metaAds.scheduler] synced ${count} ad account(s)`);
  } catch (err) {
    console.error('[metaAds.scheduler] sync run failed:', err.message);
  }

  // detection -> recommendations -> opted-in automation, for Meta campaigns, on freshly synced data
  await runAdsPipeline({ platform: 'meta', label: 'metaAds.scheduler', ctx });
};

const startMetaAdsScheduler = () => {
  console.log(`[metaAds.scheduler] starting ad account sync poller (every ${POLL_INTERVAL_MS / 1000 / 60}min)`);
  return startScheduler({ name: 'metaAds.sync', intervalMs: POLL_INTERVAL_MS, run: runSync });
};

module.exports = { startMetaAdsScheduler, runSync };
