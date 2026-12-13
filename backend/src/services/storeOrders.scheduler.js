const { processDue } = require('./metaConversions.service');
const googleConversions = require('./googleConversions.service');
const { startScheduler } = require('./schedulerRunner.service');

const INTERVAL_MS = 60 * 1000; // a purchase reaches Meta within about a minute

const orders = require('./storeOrders.service');
const privacy = require('./storePrivacy.service');
let lastScrub = 0;

const run = async () => {
  try {
    const t = await processDue();
    if (t.processed > 0) console.log(`[storeOrders.scheduler] Meta purchases: ${t.sent} sent, ${t.waiting} waiting, ${t.failed} failed, ${t.skipped} skipped`);
  } catch (err) {
    console.error('[storeOrders.scheduler] Meta run failed:', err.message);
  }
  // at most once an hour: erase the personal details of orders that have been reported (or can no longer be) and have aged
  if (Date.now() - lastScrub > 60 * 60 * 1000) {
    lastScrub = Date.now();
    try { const e = await privacy.expireResults(); if (e > 0) console.log(`[storeOrders.scheduler] removed ${e} shopper data download(s) past 30 days`); } catch (err) { console.error('[storeOrders.scheduler] expire failed:', err.message); }
    try { const c = await orders.closeUnsendable(); if (c > 0) console.log(`[storeOrders.scheduler] closed ${c} order(s) that could no longer be sent`); } catch (err) { console.error('[storeOrders.scheduler] closing unsendable orders failed:', err.message); }
    try { const n = await orders.scrubSignals(); if (n > 0) console.log(`[storeOrders.scheduler] erased the customer details of ${n} old orders`); } catch (err) { console.error('[storeOrders.scheduler] erase failed:', err.message); }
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
