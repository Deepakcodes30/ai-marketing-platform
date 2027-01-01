// Billing emails: receipt, low / empty credits, renewal reminders, trial ending, plan ended, credit note. Every email goes out ONCE per occasion and is never lost to a crash or a
// mail outage: it is first stored in billing_notifications (the unique key per business, kind and occasion is the lock), then sent, and retried from there until it is delivered.
// Text only, no links except to the app's own billing page, and no card or bank details are ever included (we never have them).
const { Op } = require('sequelize');
const { BillingNotification, BillingPayment, BillingInvoice, BillingCreditNote, BillingSubscription, OrganizationMember, User, Organization, Plan, CreditLot } = require('../models');
const env = require('../config/env');
const email = require('./email.service');
const credits = require('./credit.service');
const { rupees } = require('./invoiceRender.service');

const clock = { now: () => new Date() };
const link = () => `${env.clientUrl}/settings/billing`;
const day = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

const recipients = async (organizationId, extra = []) => {
  const owners = await OrganizationMember.findAll({ where: { organizationId, role: 'owner' }, attributes: ['userId'] });
  const users = owners.length ? await User.findAll({ where: { id: owners.map((o) => o.userId) }, attributes: ['email'] }) : [];
  return [...new Set([...users.map((u) => u.email), ...extra].filter(Boolean).map((e) => String(e).trim().toLowerCase()))];
};

// ---- the outbox -------------------------------------------------------------------------------------------------------------------------------------
// A row that is not yet 'sent' is retried by flushOutbox with a growing back-off, so a mail outage or a crash between "stored" and "sent" delays an email but never loses it. Each
// recipient is remembered once delivered, so a retry after a partial failure only sends to those still missing. Delivery is at-least-once: if the process dies after the mail
// server accepted a message but before that is written down, that one recipient can get it twice - the usual trade-off, chosen over losing a receipt.
const MAX_ATTEMPTS = 8;
const backoffMs = (attempts) => Math.min(6 * 3600000, 15 * 60000 * 2 ** Math.max(0, attempts - 1));
const LEASE_MS = 10 * 60000; // whoever is sending holds the row this long; another instance's flush leaves it alone

// Sends what is still unsent for one stored email. Returns true when every recipient has it.
const deliver = async (row) => {
  const msg = row.payload || {};
  const done = new Set(row.sentTo || []);
  let failure = null;
  for (const to of msg.to || []) {
    if (done.has(to)) continue;
    try {
      const r = await email.sendEmail({ to, subject: msg.subject, text: msg.text });
      if (r && r.success === false) throw Object.assign(new Error('not accepted'), { code: 'NOT_ACCEPTED' });
      done.add(to);
      await row.update({ sentTo: [...done] }); // written down before the next recipient, so a crash re-sends at most this one
    } catch (err) { failure = err; }
  }
  const attempts = row.attempts + 1;
  if (!failure) { await row.update({ status: 'sent', sentTo: [...done], attempts, sentAt: clock.now(), nextAttemptAt: null, lastError: null }); return true; }
  const code = String((failure && (failure.code || failure.name)) || 'ERROR').slice(0, 60);
  if (attempts >= MAX_ATTEMPTS || (failure && failure.code === 'EMAIL_BAD_RECIPIENT')) { // an address that can never work is not retried
    await row.update({ status: 'failed', attempts, nextAttemptAt: null, lastError: code });
    console.error(JSON.stringify({ event: 'billing_email_gave_up', alert: true, kind: row.kind, organizationId: row.organizationId, attempts, errorCode: code }));
  } else {
    await row.update({ attempts, nextAttemptAt: new Date(clock.now().getTime() + backoffMs(attempts)), lastError: code });
    console.error(JSON.stringify({ event: 'billing_email_failed', kind: row.kind, attempts, errorCode: code }));
  }
  return false;
};

const sendOnce = async (organizationId, kind, key, build) => {
  let claim;
  try { claim = await BillingNotification.create({ organizationId, kind, dedupeKey: String(key).slice(0, 80), status: 'pending', nextAttemptAt: new Date(clock.now().getTime() + LEASE_MS) }); }
  catch (err) { if (err.name === 'SequelizeUniqueConstraintError') return false; throw err; }
  let msg;
  try {
    msg = await build();
  } catch (err) {
    await claim.destroy().catch(() => {}); // nothing was stored: the sweep that built it will build it again
    console.error(JSON.stringify({ event: 'billing_email_failed', kind, errorType: err && err.name, code: err && err.code }));
    return false;
  }
  if (!msg || !msg.to.length) { await claim.destroy().catch(() => {}); return false; }
  await claim.update({ payload: { to: msg.to, subject: msg.subject, text: msg.text } });
  return deliver(claim);
};

// Retries every stored email that is due. Safe to run on several servers at once: a row is taken with a conditional UPDATE, so only one of them sends it.
const flushOutbox = async ({ now = clock.now(), limit = 200, organizationId = null } = {}) => {
  const out = { sent: 0, stillFailing: 0, gaveUp: 0 };
  const due = await BillingNotification.findAll({ where: { status: 'pending', payload: { [Op.ne]: null }, nextAttemptAt: { [Op.lte]: now }, ...(organizationId ? { organizationId } : {}) }, order: [['id', 'ASC']], limit });
  for (const row of due) {
    const [taken] = await BillingNotification.update({ nextAttemptAt: new Date(now.getTime() + LEASE_MS) }, { where: { id: row.id, status: 'pending', nextAttemptAt: { [Op.lte]: now } } });
    if (!taken) continue;
    await row.reload();
    if (await deliver(row)) out.sent += 1; else if (row.status === 'failed') out.gaveUp += 1; else out.stillFailing += 1;
  }
  return out;
};

const receipt = async (paymentId) => {
  const p = await BillingPayment.findByPk(paymentId);
  if (!p || p.status !== 'paid') return false;
  const inv = await BillingInvoice.findOne({ where: { paymentId: p.id } });
  return sendOnce(p.organizationId, 'receipt', `payment:${p.id}`, async () => ({
    to: await recipients(p.organizationId, [p.buyer && p.buyer.email]),
    subject: `Payment received - invoice ${inv ? inv.number : ''}`.trim(),
    text: `Thank you. We received your payment of INR ${rupees(p.totalPaise)} (including GST) for: ${p.buyer.description}.\n\n${inv ? `Invoice ${inv.number} is available to download here:\n` : 'Your billing page:\n'}${link()}`,
  }));
};

const creditNote = async (paymentId) => {
  const p = await BillingPayment.findByPk(paymentId);
  if (!p || p.status !== 'refunded') return false;
  const note = await BillingCreditNote.findOne({ where: { paymentId: p.id } });
  if (!note) return false;
  return sendOnce(p.organizationId, 'credit_note', `payment:${p.id}`, async () => ({
    to: await recipients(p.organizationId, [p.buyer && p.buyer.email]),
    subject: `Refund processed - credit note ${note.number}`,
    text: `Your payment for: ${p.buyer.description} has been refunded (INR ${rupees(p.totalPaise)} including GST). We issued credit note ${note.number} against invoice ${note.document.against.number}.\n\nYou can download it here:\n${link()}`,
  }));
};

const lowBalance = async (organizationId, balance, allowance, resetsOn) => {
  const month = clock.now().toISOString().slice(0, 7);
  const empty = balance <= 0;
  return sendOnce(organizationId, empty ? 'credits_empty' : 'credits_low', month, async () => ({
    to: await recipients(organizationId),
    subject: empty ? 'You have run out of AI credits' : 'You are running low on AI credits',
    text: `${empty ? 'Your workspace has no AI credits left, so AI actions are paused.' : `Your workspace has ${balance} of ${allowance} monthly AI credits left.`}\n\n${resetsOn ? `Credits renew on ${day(resetsOn)}. ` : ''}You can buy a credit pack or change plan here:\n${link()}`,
  }));
};

// A receipt or credit note is triggered once, by the payment itself. If that trigger never ran (a crash right after delivery) the email would not exist at all, so recent paid /
// refunded payments that have no stored email are picked up here.
const catchUp = async (now) => {
  let n = 0;
  const since = new Date(now.getTime() - 7 * 86400000);
  for (const [status, kind, send] of [['paid', 'receipt', receipt], ['refunded', 'credit_note', creditNote]]) {
    const recent = await BillingPayment.findAll({ where: { status, updatedAt: { [Op.gt]: since } }, attributes: ['id', 'organizationId'], order: [['id', 'DESC']], limit: 300 });
    if (!recent.length) continue;
    const have = new Set((await BillingNotification.findAll({ where: { kind, dedupeKey: recent.map((p) => `payment:${p.id}`) }, attributes: ['organizationId', 'dedupeKey'] })).map((r) => `${r.organizationId}:${r.dedupeKey}`));
    for (const p of recent) if (!have.has(`${p.organizationId}:payment:${p.id}`) && await send(p.id).catch(() => false)) n += 1;
  }
  return n;
};

// Everything that is due now. Safe to run as often as you like.
const notifyDue = async () => {
  const now = clock.now();
  const out = { renewal: 0, ended: 0, trial: 0, credits: 0, retried: 0, caughtUp: 0 };
  out.retried = (await flushOutbox({ now })).sent;
  out.caughtUp = await catchUp(now);
  // a suspended business is not asked to renew or buy: it cannot open the page. Receipts and credit notes still go out.
  const active = await require('./accountStatus.service').activeOnly();
  const in7 = new Date(now.getTime() + 7 * 86400000); const in1 = new Date(now.getTime() + 86400000);

  for (const sub of await BillingSubscription.findAll({ where: { status: 'active', paidThrough: { [Op.gt]: now, [Op.lte]: in7 }, ...active }, limit: 1000 })) {
    const plan = await Plan.findByPk(sub.planId);
    const soon = sub.paidThrough <= in1;
    const sent = await sendOnce(sub.organizationId, soon ? 'renewal_1' : 'renewal_7', day(sub.paidThrough), async () => ({
      to: await recipients(sub.organizationId),
      subject: soon ? 'Your plan ends tomorrow' : 'Your plan ends in a week',
      text: `Your ${plan ? plan.name : ''} plan is paid until ${day(sub.paidThrough)}. Plans do not renew by themselves. To keep your plan and monthly credits, renew here before then:\n${link()}`,
    }));
    if (sent) out.renewal += 1;
  }
  for (const sub of await BillingSubscription.findAll({ where: { status: 'expired', paidThrough: { [Op.gte]: new Date(now.getTime() - 3 * 86400000) }, ...active }, limit: 1000 })) {
    const sent = await sendOnce(sub.organizationId, 'term_ended', day(sub.paidThrough), async () => ({
      to: await recipients(sub.organizationId),
      subject: 'Your plan has ended',
      text: `Your paid plan ended on ${day(sub.paidThrough)}. Your content and settings are safe, but AI actions are paused until you renew. Renew here:\n${link()}`,
    }));
    if (sent) out.ended += 1;
  }
  const trials = await Plan.findAll({ where: { billingPeriod: 'one_time' } });
  for (const plan of trials.filter((p) => p.trialDays)) {
    const orgs = await Organization.findAll({ where: { status: 'active', planId: plan.id, createdAt: { [Op.gt]: new Date(now.getTime() - plan.trialDays * 86400000), [Op.lte]: new Date(now.getTime() - (plan.trialDays - 3) * 86400000) } }, attributes: ['id', 'createdAt'], limit: 1000 });
    for (const o of orgs) {
      const ends = new Date(o.createdAt.getTime() + plan.trialDays * 86400000);
      if (await sendOnce(o.id, 'trial_ending', 'once', async () => ({
        to: await recipients(o.id),
        subject: 'Your free trial ends soon',
        text: `Your free trial ends on ${day(ends)}. Choose a plan to keep using AI actions:\n${link()}`,
      }))) out.trial += 1;
    }
  }
  // Low / empty credits: only for the billing modes the policy names (env.billing.lowBalanceEmailModes; default 'enforce' = businesses that are really charged). A business that is
  // low but not covered by the policy is COUNTED in a log line, so a suppressed warning is never silent.
  const cutoff = new Date(now.getTime() - 70 * 86400000);
  const rows = await CreditLot.findAll({ where: { createdAt: { [Op.gt]: cutoff }, ...active }, attributes: ['organizationId'], group: ['organization_id'], limit: 2000 });
  const suppressed = {};
  for (const r of rows) {
    const mode = await credits.getMode(r.organizationId);
    if (mode === 'off') continue; // no balance is shown or spent
    const b = await credits.balance(r.organizationId);
    if (!b.enabled || !b.plan) continue;
    const allowance = b.plan.monthlyCredits;
    if (!(b.balance <= 0 || (allowance > 0 && b.balance / allowance < env.billing.lowBalancePercent / 100))) continue;
    if (!env.billing.lowBalanceEmailModes.includes(mode)) { suppressed[mode] = (suppressed[mode] || 0) + 1; continue; }
    if (await lowBalance(r.organizationId, b.balance, allowance, b.nextReset)) out.credits += 1;
  }
  if (Object.keys(suppressed).length) console.log(JSON.stringify({ event: 'billing_low_balance_not_emailed', byMode: suppressed, policy: env.billing.lowBalanceEmailModes }));
  return out;
};

module.exports = { clock, creditNote, receipt, lowBalance, notifyDue, flushOutbox, recipients };
