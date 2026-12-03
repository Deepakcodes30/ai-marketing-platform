const { refreshExpiringTokens } = require('./socialAccount.service');
const { startScheduler } = require('./schedulerRunner.service');

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // a 60-day login is renewed with 10 days to spare, so every 6 hours is plenty

const runRefresh = async () => {
  try {
    const r = await refreshExpiringTokens();
    if (r.refreshed || r.expired || r.failed) {
      console.log(`[socialTokenRefresh.scheduler] renewed ${r.refreshed}, expired ${r.expired}, failed ${r.failed}`);
    }
  } catch (err) {
    console.error('[socialTokenRefresh.scheduler] run failed:', err.message);
  }
};

// Keeps directly connected Instagram accounts connected: their login lasts about 60 days and is renewed before it runs out.
const startSocialTokenRefreshScheduler = () => {
  console.log(`[socialTokenRefresh.scheduler] starting login renewal check (every ${CHECK_INTERVAL_MS / 1000 / 60 / 60}h)`);
  return startScheduler({ name: 'social.tokenRefresh', intervalMs: CHECK_INTERVAL_MS, run: runRefresh, runOnStart: true });
};

module.exports = { startSocialTokenRefreshScheduler, runRefresh };
