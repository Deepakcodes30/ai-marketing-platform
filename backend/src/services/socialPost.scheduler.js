const { findDuePosts, autoPublishDuePost } = require('./socialPost.service');

const POLL_INTERVAL_MS = 60 * 1000;

const checkAndPublishDuePosts = async () => {
  try {
    const duePosts = await findDuePosts();
    if (duePosts.length === 0) return;

    console.log(`[socialPost.scheduler] found ${duePosts.length} due post(s) to auto-publish`);
    for (const post of duePosts) {
      await autoPublishDuePost(post);
    }
  } catch (err) {
    console.error('[socialPost.scheduler] error while checking for due posts:', err.message);
  }
};

// Called once from server.js at startup. Intentionally simple - a
// setInterval poller, not a real job queue, since this app runs as a
// single instance today and a queue (Redis/BullMQ) would be new
// infrastructure not yet justified by scale.
const startAutoPublishScheduler = () => {
  console.log(`[socialPost.scheduler] starting auto-publish poller (every ${POLL_INTERVAL_MS / 1000}s)`);
  setInterval(checkAndPublishDuePosts, POLL_INTERVAL_MS);
};

module.exports = { startAutoPublishScheduler, checkAndPublishDuePosts };
