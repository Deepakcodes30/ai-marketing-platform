const { processDue } = require('./metaConversions.service');
const googleConversions = require('./googleConversions.service');
const { startScheduler } = require('./schedulerRunner.service');

const INTERVAL_MS = 60 * 1000; // a purchase reaches Meta within about a minute

const run = async () => {
  try {
    const t = await processDue();
    if (t.processed > 0) console.log(`[storeOrders.scheduler] Meta purchases: ${t.sent} sent, ${t.waiting} waiting, ${t.failed} failed, ${t.skipped} skipped`);
  } catch (err) {
    console.error('[storeOrders.scheduler] Meta run failed:', err.message);
  }
  try {
    const g = await googleConversions.processDue();
    if (g.processed > 0) console.log(`[storeOrders.scheduler] Google purchases: ${g.sent} sent, ${g.waiting} waiting, ${g.failed} failed, ${g.skipped} skipped`);
  } catch (err) {
    console.error('[storeOrders.scheduler] Google run failed:', err.message);
  }
};

const startStoreOrdersScheduler = () => {
  console.log('[storeOrders.scheduler] starting purchase sender (every 1min)');
  return startScheduler({ name: 'storeOrders.metaPurchases', intervalMs: INTERVAL_MS, run });
};

module.exports = { startStoreOrdersScheduler };
