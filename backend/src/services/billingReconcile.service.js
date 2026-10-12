// Compares what the payment provider says it took with what we recorded, over a time window. The audit checks our own records for consistency; this is the check that
// money taken was delivered, and that refunds the provider made are on our books. Read-only unless apply is true, and then only two safe, idempotent repairs are made:
// settling a payment the provider captured (the same amount-checked settlement the webhook uses) and recording a refund the provider made (which issues its credit note).
const { Op } = require('sequelize');
const env = require('../config/env');
const payments = require('./payments');
const billing = require('./billing.service');
const { BillingPayment, BillingCreditNote } = require('../models');

const clock = { now: () => new Date() };
const finding = (severity, code, text, ref = {}) => ({ severity, code, text, ...ref });

// Reads the provider's payments over [from, to) in bounded slices. A slice the provider says is too big (WINDOW_TRUNCATED) is halved until it fits or is under MIN_SLICE_MS,
// and a slice that still cannot be read completely is reported as incomplete, never silently treated as empty. Duplicates across slices are removed by payment id.
const MIN_SLICE_MS = 60 * 60000;
const readWindow = async (provider, from, to, state) => {
  try {
    const items = await provider.listPayments({ from, to });
    state.slices += 1;
    return items;
  } catch (err) {
    if (!err || err.code !== 'WINDOW_TRUNCATED') throw err;
    const span = to.getTime() - from.getTime();
    if (span <= MIN_SLICE_MS) { state.incomplete.push({ from, to }); return []; }
    const mid = new Date(from.getTime() + Math.floor(span / 2));
    return [...await readWindow(provider, from, mid, state), ...await readWindow(provider, mid, to, state)];
  }
};

const reconcile = async ({ days = 3, apply = false } = {}) => {
  const requested = Number(days) || 3;
  const d = Math.min(Math.max(requested, 1), 31);
  const to = clock.now();
  const from = new Date(to.getTime() - d * 864e5);
  const provider = payments.get();
  const state = { slices: 0, incomplete: [] };
  const remoteAll = [];
  for (let t = from.getTime(); t < to.getTime(); t += 864e5) remoteAll.push(...await readWindow(provider, new Date(t), new Date(Math.min(t + 864e5, to.getTime())), state));
  const remote = [...new Map(remoteAll.map((r) => [r.providerPaymentId, r])).values()];
  const complete = state.incomplete.length === 0;
  const inIncomplete = (date) => state.incomplete.some((w) => date >= w.from && date < w.to);
  const ours = await BillingPayment.findAll({ where: { provider: provider.name, createdAt: { [Op.gte]: new Date(from.getTime() - 864e5) } } }); // an order can be paid a day after it was made
  const byOrder = new Map(ours.map((p) => [p.providerOrderId, p]));
  const findings = []; const fixed = [];
  const seenOrders = new Set();

  for (const r of remote) {
    if (r.status !== 'captured' && r.status !== 'refunded') continue; // failed / authorized-only payments moved no money
    const mine = r.orderId ? byOrder.get(r.orderId) : null;
    if (!mine) { findings.push(finding('warn', 'unknown_at_provider', `The provider took payment ${r.providerPaymentId} (${r.amountPaise} paise) for an order we have no record of.`, { providerPaymentId: r.providerPaymentId })); continue; }
    seenOrders.add(r.orderId);
    if (r.amountPaise !== mine.totalPaise) { findings.push(finding('error', 'amount_differs', `Payment ${mine.id}: provider took ${r.amountPaise} paise but the order was for ${mine.totalPaise}.`, { organizationId: mine.organizationId, paymentId: mine.id })); continue; }
    if (mine.status === 'created' || mine.status === 'expired' || mine.status === 'failed') {
      const f = finding('error', 'taken_not_delivered', `Payment ${mine.id}: the provider took the money but we show "${mine.status}", so the customer got nothing.`, { organizationId: mine.organizationId, paymentId: mine.id });
      if (apply) { try { await billing.settle(mine.id, { providerPaymentId: r.providerPaymentId, amountPaise: r.amountPaise }); f.repaired = true; fixed.push(mine.id); } catch { f.repaired = false; } }
      findings.push(f);
    }
    if (r.refundedPaise > 0) {
      const notes = await BillingCreditNote.findAll({ where: { paymentId: mine.id }, attributes: ['totalPaise'] });
      const ourRefunded = notes.reduce((n, x) => n + x.totalPaise, 0);
      if (r.refundedPaise > ourRefunded) {
        const f = finding('error', 'refund_not_recorded', `Payment ${mine.id}: the provider refunded ${r.refundedPaise} paise but our credit notes cover ${ourRefunded}.`, { organizationId: mine.organizationId, paymentId: mine.id });
        if (apply) { try { const x = await billing.refund(mine.id, { amountPaise: r.refundedPaise - ourRefunded, eventId: `recon:${mine.id}:${r.refundedPaise}` }); f.repaired = !!x; } catch { f.repaired = false; } }
        findings.push(f);
      }
    }
  }
  for (const mine of ours) {
    // absence from an incompletely read slice proves nothing, so no "not at provider" claim is made for payments that fall inside one
    if ((mine.status === 'paid' || mine.status === 'refunded') && !seenOrders.has(mine.providerOrderId) && mine.paidAt && mine.paidAt >= from && !inIncomplete(mine.paidAt)) {
      findings.push(finding('error', 'paid_not_at_provider', `Payment ${mine.id} is recorded as paid but the provider shows no captured payment for its order in this window.`, { organizationId: mine.organizationId, paymentId: mine.id }));
    }
  }
  if (!complete) findings.push(finding('error', 'window_incomplete', `${state.incomplete.length} time slice(s) had more payments than could be read, so this check does NOT cover them. Re-run with a shorter window.`));
  if (requested > 31) findings.push(finding('warn', 'window_clamped', `Only the last 31 days are checked; ${requested} were asked for. Run again for older periods.`));
  return { window: { from, to }, providerPayments: remote.length, ourPayments: ours.length, slices: state.slices, complete, incompleteSlices: state.incomplete, ok: complete && !findings.some((f) => f.severity === 'error' && f.repaired !== true), repaired: fixed.length, findings };
};

module.exports = { clock, reconcile };
