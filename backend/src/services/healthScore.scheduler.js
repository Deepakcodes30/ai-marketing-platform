const { snapshotHealthScoresForAll } = require('./marketingHealthScore.service');
const { startScheduler } = require('./schedulerRunner.service');

const POLL_INTERVAL_MS = 24 * 60 * 60 * 1000; // a daily check; a business gets a new score only when its latest is nearly a week old (see snapshotDue)

const runHealthScoreCheck = async () => {
  try {
    const result = await snapshotHealthScoresForAll();
    if (result.recorded > 0 || result.failed > 0) console.log(`[healthScore.scheduler] recorded ${result.recorded} score(s), ${result.failed} failed`);
  } catch (err) {
    console.error('[healthScore.scheduler] run failed:', err.message);
  }
};

const startHealthScoreScheduler = () => {
  console.log(`[healthScore.scheduler] starting daily check (every ${POLL_INTERVAL_MS / 1000 / 60 / 60}h)`);
  return startScheduler({ name: 'healthScore.check', intervalMs: POLL_INTERVAL_MS, run: runHealthScoreCheck });
};

module.exports = { startHealthScoreScheduler, runHealthScoreCheck };
