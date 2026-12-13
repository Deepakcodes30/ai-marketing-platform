const { startScheduler } = require('./schedulerRunner.service');
const batches = require('./contentBatch.service');

const INTERVAL_MS = 60 * 1000; // a batch whose worker died is picked up within about a minute of its lease running out

const run = async () => {
  try {
    const n = await batches.recoverBatches();
    if (n > 0) console.log(`[contentBatch.scheduler] carrying on with ${n} batch(es) whose worker stopped`);
    const v = await batches.settlePendingVideos();
    if (v.attached || v.failed) console.log(`[contentBatch.scheduler] videos that were still rendering: ${v.attached} attached to their posts, ${v.failed} failed`);
  } catch (err) {
    console.error('[contentBatch.scheduler] run failed:', err.message);
  }
};

const startContentBatchScheduler = () => startScheduler({ name: 'contentBatch.recover', intervalMs: INTERVAL_MS, run });

module.exports = { startContentBatchScheduler, run };
