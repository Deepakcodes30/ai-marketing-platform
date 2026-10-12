const billing = require('./billing.service');
const { startScheduler } = require('./schedulerRunner.service');

const INTERVAL_MS = 60 * 60 * 1000;

const run = async () => {
  try {
    const r = await billing.sweep();
    const n = await require('./billingNotify.service').notifyDue();
    if (r.lapsed || r.expiredCheckouts || r.recovered || r.refundsReapplied || Object.values(n).some(Boolean)) console.log(JSON.stringify({ event: 'billing_sweep', ...r, emails: n }));
  } catch (err) {
    console.error(JSON.stringify({ event: 'billing_sweep_failed', errorType: err && err.name }));
  }
};

module.exports = { startBillingScheduler: () => startScheduler({ name: 'billing.sweep', intervalMs: INTERVAL_MS, run }), runBillingSweep: run };
