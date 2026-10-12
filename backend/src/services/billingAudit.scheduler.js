const { audit } = require('./billingAudit.service');
const env = require('../config/env');
const { startScheduler } = require('./schedulerRunner.service');

const INTERVAL_MS = 24 * 60 * 60 * 1000;

// Once a day, look for anything wrong in the money and credit records and write it to the log (counts and references only, never amounts of personal data).
// It never changes data. A clean day writes nothing.
const run = async () => {
  try {
    const r = await audit();
    if (r.findings.length) console.error(JSON.stringify({ event: 'billing_audit', errors: r.errors, warnings: r.warnings, findings: r.findings.slice(0, 50).map((f) => ({ code: f.code, severity: f.severity, organizationId: f.organizationId || null, paymentId: f.paymentId || null })) }));
  } catch (err) {
    console.error(JSON.stringify({ event: 'billing_audit_failed', errorType: err && err.name }));
  }
  // Against the real provider only: did every payment they took reach us, and every refund they made? Report only, never repair on its own.
  if (env.payments.provider === 'razorpay') {
    try {
      const r = await require('./billingReconcile.service').reconcile({ days: 3 });
      if (r.findings.length) console.error(JSON.stringify({ event: 'billing_reconcile', errors: r.findings.filter((f) => f.severity === 'error').length, findings: r.findings.slice(0, 50).map((f) => ({ code: f.code, severity: f.severity, paymentId: f.paymentId || null })) }));
    } catch (err) {
      console.error(JSON.stringify({ event: 'billing_reconcile_failed', errorType: err && err.name }));
    }
  }
};

module.exports = { startBillingAuditScheduler: () => startScheduler({ name: 'billing.audit', intervalMs: INTERVAL_MS, run }), runBillingAudit: run };
