// A read-only health check of the money and credit records. It never changes anything; it reports what a person should look at. Safe to run any time,
// including while the system is serving traffic. Each finding names the business or payment so it can be followed up.
const { Op, fn, col } = require('sequelize');
const env = require('../config/env');
const { sequelize, CreditLot, CreditHold, CreditTransaction, BillingPayment, BillingInvoice, BillingCreditNote, CreditNoteCounter, BillingSubscription, BillingWebhookEvent, InvoiceCounter, Organization, SubscriptionTerm } = require('../models');

const clock = { now: () => new Date() };
const finding = (severity, code, text, ref = {}) => ({ severity, code, text, ...ref });
const LIMIT = 200; // the most findings listed per check; the count is still exact

// The ledger must explain every credit: what the transactions add up to is what the lots hold.
const ledger = async (organizationId) => {
  const out = [];
  const where = organizationId ? { organizationId } : {};
  const lots = await CreditLot.findAll({ where, attributes: ['organizationId', [fn('SUM', col('remaining')), 'remaining']], group: ['organizationId'], raw: true });
  const txs = await CreditTransaction.findAll({ where, attributes: ['organizationId', [fn('SUM', col('amount')), 'amount']], group: ['organizationId'], raw: true });
  const tx = new Map(txs.map((r) => [r.organizationId, Number(r.amount)]));
  const seen = new Set();
  for (const l of lots) {
    seen.add(l.organizationId);
    const t = tx.get(l.organizationId) || 0;
    if (t !== Number(l.remaining)) out.push(finding('error', 'ledger_mismatch', `Lots hold ${l.remaining} credits but the transactions add up to ${t}.`, { organizationId: l.organizationId }));
  }
  for (const [orgId, t] of tx) if (!seen.has(orgId) && t !== 0) out.push(finding('error', 'ledger_mismatch', `Transactions add up to ${t} but the business has no credit lots.`, { organizationId: orgId }));
  const bad = await CreditLot.findAll({ where: { ...where, [Op.or]: [{ remaining: { [Op.lt]: 0 } }, sequelize.where(col('remaining'), Op.gt, col('granted'))] }, limit: LIMIT });
  for (const l of bad) out.push(finding('error', 'lot_out_of_range', `Lot ${l.id} has ${l.remaining} left of ${l.granted} granted.`, { organizationId: l.organizationId }));
  return out;
};

// A hold is a reservation made while an action runs. One that stays open long past the sweeper's limit means the sweeper is not running.
const holds = async (organizationId) => {
  const cutoff = new Date(clock.now().getTime() - env.billing.staleHoldMinutes * 2 * 60000);
  const rows = await CreditHold.findAll({ where: { status: 'held', createdAt: { [Op.lt]: cutoff }, ...(organizationId ? { organizationId } : {}) }, limit: LIMIT });
  return rows.map((h) => finding('warn', 'stuck_hold', `Hold ${h.id} (${h.amount} credits) has been open since ${h.createdAt.toISOString()}. Is the credit sweeper running?`, { organizationId: h.organizationId }));
};

const payments = async (organizationId) => {
  const out = [];
  const org = organizationId ? { organizationId } : {};
  const hourAgo = new Date(clock.now().getTime() - 3600000);
  const unfulfilled = await BillingPayment.findAll({ where: { ...org, status: 'paid', fulfilledAt: null, paidAt: { [Op.lt]: hourAgo } }, limit: LIMIT });
  for (const p of unfulfilled) out.push(finding('error', 'paid_not_delivered', `Payment ${p.id} was paid but the plan or credits were not delivered. The next webhook retry or confirm will finish it, or re-run settlement.`, { organizationId: p.organizationId, paymentId: p.id }));
  const mismatched = await BillingPayment.findAll({ where: { ...org, status: 'mismatch' }, limit: LIMIT });
  for (const p of mismatched) out.push(finding('error', 'amount_mismatch', `Payment ${p.id}: the amount paid did not match the order. Nothing was delivered. Check with Razorpay, then refund or fix by hand.`, { organizationId: p.organizationId, paymentId: p.id }));
  const paid = await BillingPayment.findAll({ where: { ...org, status: { [Op.in]: ['paid', 'refunded'] } }, attributes: ['id', 'organizationId'], limit: 5000, order: [['id', 'DESC']] });
  if (paid.length) {
    const have = new Set((await BillingInvoice.findAll({ where: { paymentId: paid.map((p) => p.id) }, attributes: ['paymentId'], raw: true })).map((i) => String(i.paymentId)));
    for (const p of paid) if (!have.has(String(p.id))) out.push(finding('error', 'no_invoice', `Payment ${p.id} is paid but has no invoice.`, { organizationId: p.organizationId, paymentId: p.id }));
  }
  const refunded = await BillingPayment.findAll({ where: { ...org, status: 'refunded' }, attributes: ['id', 'organizationId'], limit: 5000 });
  if (refunded.length) {
    const haveNote = new Set((await BillingCreditNote.findAll({ where: { paymentId: refunded.map((p) => p.id) }, attributes: ['paymentId'], raw: true })).map((n) => String(n.paymentId)));
    for (const p of refunded) if (!haveNote.has(String(p.id))) out.push(finding('error', 'no_credit_note', `Payment ${p.id} was refunded but has no credit note. Refunds before credit notes existed need one issued by hand.`, { organizationId: p.organizationId, paymentId: p.id }));
  }
  return out;
};

// Invoice numbers must run 1..N with no gap and no repeat within each financial year (a GST requirement). Not scoped to one business.
const invoiceNumbers = async () => {
  const out = [];
  const counters = await InvoiceCounter.findAll();
  const all = await BillingInvoice.findAll({ attributes: ['number'], raw: true });
  const byFy = new Map();
  for (const { number } of all) {
    const m = /\/(\d\d-\d\d)\/(\d+)$/.exec(number);
    if (!m) { out.push(finding('error', 'invoice_number_format', `Invoice number "${number}" is not in the expected format.`)); continue; }
    if (!byFy.has(m[1])) byFy.set(m[1], []);
    byFy.get(m[1]).push(Number(m[2]));
  }
  for (const c of counters) {
    const seqs = (byFy.get(c.financialYear) || []).sort((a, b) => a - b);
    const max = seqs.length ? seqs[seqs.length - 1] : 0;
    if (seqs.length !== new Set(seqs).size) out.push(finding('error', 'invoice_duplicate', `Financial year ${c.financialYear} has a repeated invoice number.`));
    if (seqs.length !== max || max !== c.lastSeq) out.push(finding('error', 'invoice_gap', `Financial year ${c.financialYear}: counter is at ${c.lastSeq}, ${seqs.length} invoices exist, highest number is ${max}. Numbers must run 1..N with no gaps.`));
  }
  for (const fy of byFy.keys()) if (!counters.find((c) => c.financialYear === fy)) out.push(finding('error', 'invoice_gap', `Invoices exist for ${fy} but there is no counter for it.`));
  // credit notes: same rule, their own series
  const notes = await BillingCreditNote.findAll({ attributes: ['number'], raw: true });
  const noteFy = new Map();
  for (const { number } of notes) {
    const m = /^CN\/(\d\d-\d\d)\/(\d+)$/.exec(number);
    if (!m) { out.push(finding('error', 'credit_note_number_format', `Credit note number "${number}" is not in the expected format.`)); continue; }
    if (!noteFy.has(m[1])) noteFy.set(m[1], []);
    noteFy.get(m[1]).push(Number(m[2]));
  }
  const noteCounters = await CreditNoteCounter.findAll();
  for (const c of noteCounters) {
    const seqs = (noteFy.get(c.financialYear) || []).sort((a, b) => a - b);
    const max = seqs.length ? seqs[seqs.length - 1] : 0;
    if (seqs.length !== new Set(seqs).size || seqs.length !== max || max !== c.lastSeq) out.push(finding('error', 'credit_note_gap', `Credit notes for ${c.financialYear}: counter is at ${c.lastSeq}, ${seqs.length} exist, highest number is ${max}. Numbers must run 1..N with no gaps or repeats.`));
  }
  for (const fy of noteFy.keys()) if (!noteCounters.find((c) => c.financialYear === fy)) out.push(finding('error', 'credit_note_gap', `Credit notes exist for ${fy} but there is no counter for it.`));
  return out;
};

// An active paid term must match what the business is actually on.
const subscriptions = async (organizationId) => {
  const out = [];
  const subs = await BillingSubscription.findAll({ where: { status: 'active', ...(organizationId ? { organizationId } : {}) }, limit: 5000 });
  for (const s of subs) {
    const org = await Organization.findByPk(s.organizationId, { attributes: ['id', 'planId'] });
    if (!org) out.push(finding('error', 'orphan_subscription', 'A paid term belongs to a business that no longer exists.', { organizationId: s.organizationId }));
    else if (org.planId !== s.planId && s.paidThrough > clock.now()) out.push(finding('warn', 'plan_differs_from_term', `Paid term is for plan ${s.planId} but the business is on plan ${org.planId}.`, { organizationId: s.organizationId }));
    else if (s.paidThrough < new Date(clock.now().getTime() - 2 * 3600000)) out.push(finding('warn', 'term_not_lapsed', `Paid term ended ${s.paidThrough.toISOString()} but is still active. Is the hourly billing job running?`, { organizationId: s.organizationId }));
    // The running term was refunded while an early renewal was already paid: the renewal keeps its dates, so the refunded days are still being given. A person decides.
    const terms = s.paidThrough > clock.now() ? await SubscriptionTerm.findAll({ where: { organizationId: s.organizationId, planId: s.planId, paymentId: { [Op.ne]: null }, endsAt: { [Op.gt]: clock.now() } } }) : [];
    if (terms.length < 2) continue;
    const gone = new Set((await BillingPayment.findAll({ where: { id: terms.map((t) => t.paymentId), status: 'refunded' }, attributes: ['id'] })).map((p) => Number(p.id)));
    const kept = terms.filter((t) => !gone.has(t.paymentId));
    for (const t of terms) {
      if (gone.has(t.paymentId) && t.endsAt <= s.paidThrough && !kept.some((k) => k.startsAt < t.endsAt && k.endsAt > t.startsAt)) out.push(finding('warn', 'refunded_time_left', `Payment ${t.paymentId} was refunded, but its days (until ${t.endsAt.toISOString().slice(0, 10)}) are still part of the paid time because a later renewal keeps its own dates.`, { organizationId: s.organizationId, paymentId: t.paymentId }));
    }
  }
  return out;
};

const webhooks = async () => {
  const failed = await BillingWebhookEvent.count({ where: { outcome: 'failed', createdAt: { [Op.gt]: new Date(clock.now().getTime() - 7 * 864e5) } } });
  const stuck = await BillingWebhookEvent.count({ where: { outcome: 'received', createdAt: { [Op.lt]: new Date(clock.now().getTime() - 3600000) } } });
  const out = [];
  if (failed) out.push(finding('warn', 'webhook_failed', `${failed} payment notification(s) from the last 7 days failed to process. Razorpay retries them; if this stays, check the logs.`));
  const review = await BillingWebhookEvent.count({ where: { outcome: 'review' } });
  if (review) out.push(finding('warn', 'refund_needs_review', `${review} refund notification(s) were for PART of a payment and were not applied automatically. Decide each by hand: a partial credit note and which credits to take back.`));
  if (stuck) out.push(finding('warn', 'webhook_stuck', `${stuck} payment notification(s) were received over an hour ago and never finished.`));
  return out;
};

// organizationId limits the checks that belong to one business; invoice numbering and webhooks are platform-wide and run only for a full audit.
const audit = async ({ organizationId = null } = {}) => {
  const orgId = organizationId ? Number(organizationId) : null;
  const parts = [await ledger(orgId), await holds(orgId), await payments(orgId), await subscriptions(orgId)];
  if (!orgId) parts.push(await invoiceNumbers(), await webhooks());
  const findings = parts.flat();
  return { ok: !findings.some((f) => f.severity === 'error'), errors: findings.filter((f) => f.severity === 'error').length, warnings: findings.filter((f) => f.severity === 'warn').length, findings };
};

module.exports = { clock, audit, ledger, holds, payments, invoiceNumbers, subscriptions, webhooks };
