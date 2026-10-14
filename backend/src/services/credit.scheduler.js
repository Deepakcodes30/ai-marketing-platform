const credits = require('./credit.service');
const { startScheduler } = require('./schedulerRunner.service');

const INTERVAL_MS = 15 * 60 * 1000; // stale holds should come back within minutes; expiry is also applied lazily on every balance read and spend, so this is housekeeping

const runSweep = async () => {
  try {
    const released = await credits.sweepStaleHolds();
    const expired = await credits.sweepExpired();
    const videos = await require('./videoGeneration.service').recoverVideos();
    if (videos.completed || videos.failed || videos.reconciled) console.log(JSON.stringify({ event: 'video_recovery', ...videos }));
    if (released || expired) console.log(JSON.stringify({ event: 'credit_sweep', releasedHolds: released, expiredLots: expired }));
  } catch (err) {
    console.error(JSON.stringify({ event: 'credit_sweep_failed', errorType: err && err.name }));
  }
};

const startCreditScheduler = () => startScheduler({ name: 'credits.sweep', intervalMs: INTERVAL_MS, run: runSweep });

module.exports = { startCreditScheduler, runSweep };
