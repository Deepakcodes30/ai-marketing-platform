// Billing emails: receipt, low / empty credits, renewal reminders, trial ending, plan ended. Every email is sent AT MOST ONCE per occasion: the sender first claims a row in
// billing_notifications (unique per business, kind and occasion) and only the one that got the row sends. If sending fails the claim is released so the next sweep tries again.
// Text only, no links except to the app's own billing page, and no card or bank details are ever included (we never have them).
const { Op } = require('sequelize');
const { BillingNotification, BillingPayment, BillingInvoice, BillingCreditNote, BillingSubscription, BillingProfile, OrganizationMember, User, Organization, Plan, CreditLot } = require('../models');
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

const sendOnce = async (organizationId, kind, key, build) => {
  let claim;
  try { claim = await BillingNotification.create({ organizationId, kind, dedupeKey: String(key).slice(0, 80) }); }
  catch (err) { if (err.name === 'SequelizeUniqueConstraintError') return false; throw err; }
  try {
    const msg = await build();
    if (!msg || !msg.to.length) { await claim.destroy(); return false; }
    for (const to of msg.to) await email.sendEmail({ to, subject: msg.subject, text: msg.text });
    return true;
  } catch (err) {
    await claim.destroy().catch(() => {});
    console.error(JSON.stringify({ event: 'billing_email_failed', kind, errorType: err && err.name, code: err && err.code }));
    return false;
  }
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

// Everything that is due now. Safe to run as often as you like.
const notifyDue = async () => {
  const now = clock.now();
  const out = { renewal: 0, ended: 0, trial: 0, credits: 0 };
  const in7 = new Date(now.getTime() + 7 * 86400000); const in1 = new Date(now.getTime() + 86400000);

  for (const sub of await BillingSubscription.findAll({ where: { status: 'active', paidThrough: { [Op.gt]: now, [Op.lte]: in7 } }, limit: 1000 })) {
    const plan = await Plan.findByPk(sub.planId);
    const soon = sub.paidThrough <= in1;
    const sent = await sendOnce(sub.organizationId, soon ? 'renewal_1' : 'renewal_7', day(sub.paidThrough), async () => ({
      to: await recipients(sub.organizationId),
      subject: soon ? 'Your plan ends tomorrow' : 'Your plan ends in a week',
      text: `Your ${plan ? plan.name : ''} plan is paid until ${day(sub.paidThrough)}. Plans do not renew by themselves. To keep your plan and monthly credits, renew here before then:\n${link()}`,
    }));
    if (sent) out.renewal += 1;
  }
  for (const sub of await BillingSubscription.findAll({ where: { status: 'expired', paidThrough: { [Op.gte]: new Date(now.getTime() - 3 * 86400000) } }, limit: 1000 })) {
    const sent = await sendOnce(sub.organizationId, 'term_ended', day(sub.paidThrough), async () => ({
      to: await recipients(sub.organizationId),
      subject: 'Your plan has ended',
      text: `Your paid plan ended on ${day(sub.paidThrough)}. Your content and settings are safe, but AI actions are paused until you renew. Renew here:\n${link()}`,
    }));
    if (sent) out.ended += 1;
  }
  const trials = await Plan.findAll({ where: { billingPeriod: 'one_time' } });
  for (const plan of trials.filter((p) => p.trialDays)) {
    const orgs = await Organization.findAll({ where: { planId: plan.id, createdAt: { [Op.gt]: new Date(now.getTime() - plan.trialDays * 86400000), [Op.lte]: new Date(now.getTime() - (plan.trialDays - 3) * 86400000) } }, attributes: ['id', 'createdAt'], limit: 1000 });
    for (const o of orgs) {
      const ends = new Date(o.createdAt.getTime() + plan.trialDays * 86400000);
      if (await sendOnce(o.id, 'trial_ending', 'once', async () => ({
        to: await recipients(o.id),
        subject: 'Your free trial ends soon',
        text: `Your free trial ends on ${day(ends)}. Choose a plan to keep using AI actions:\n${link()}`,
      }))) out.trial += 1;
    }
  }
  const cutoff = new Date(now.getTime() - 70 * 86400000);
  const rows = await CreditLot.findAll({ where: { createdAt: { [Op.gt]: cutoff } }, attributes: ['organizationId'], group: ['organization_id'], limit: 2000 });
  for (const r of rows) {
    if ((await credits.getMode(r.organizationId)) !== 'enforce') continue;
    const b = await credits.balance(r.organizationId);
    if (!b.enabled || !b.plan) continue;
    const allowance = b.plan.monthlyCredits;
    if (b.balance <= 0 || (allowance > 0 && b.balance / allowance < 0.2)) {
      if (await lowBalance(r.organizationId, b.balance, allowance, b.nextReset)) out.credits += 1;
    }
  }
  return out;
};

module.exports = { clock, creditNote, receipt, lowBalance, notifyDue, recipients };
