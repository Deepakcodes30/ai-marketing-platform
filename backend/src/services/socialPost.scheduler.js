const { findDuePosts, autoPublishDuePost, reconcileUncertainPublishes } = require('./socialPost.service');
const { startScheduler } = require('./schedulerRunner.service');

const POLL_INTERVAL_MS = 60 * 1000;

const checkAndPublishDuePosts = async (ctx) => {
  try {
    const checked = await reconcileUncertainPublishes();
    if (checked.published || checked.not_published) console.log(`[socialPost.scheduler] checked uncertain publishes: ${checked.published} were posted, ${checked.not_published} were not`);
    const duePosts = await findDuePosts();
    if (duePosts.length === 0) return;

    console.log(`[socialPost.scheduler] found ${duePosts.length} due post(s) to auto-publish`);
    for (const post of duePosts) {
      ctx?.assertHeld(); // a process that lost its lease must not publish
      await autoPublishDuePost(post);
    }
  } catch (err) {
    if (err.code === 'LEASE_LOST') throw err;
    console.error('[socialPost.scheduler] error while checking for due posts:', err.message);
  }
};

// Called once from server.js at startup. Intentionally simple - a
// setInterval poller, not a real job queue, since this app runs as a
// single instance today and a queue (Redis/BullMQ) would be new
// infrastructure not yet justified by scale.
const startAutoPublishScheduler = () => {
  console.log(`[socialPost.scheduler] starting auto-publish poller (every ${POLL_INTERVAL_MS / 1000}s)`);
  return startScheduler({ name: 'socialPost.autoPublish', intervalMs: POLL_INTERVAL_MS, run: checkAndPublishDuePosts });
};

module.exports = { startAutoPublishScheduler, checkAndPublishDuePosts };
