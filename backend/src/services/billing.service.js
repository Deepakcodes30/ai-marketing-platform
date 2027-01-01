// Buying a plan or a credit pack, and what happens after the money arrives.
//   * Plans are PREPAID terms (1-12 months): nothing renews or debits by itself. When a term ends the business drops back to the trial plan (features stay, credits stop).
//   * A payment is confirmed twice - by the browser's signed callback and by the provider's signed webhook - and both end in settle(), which is idempotent:
//     the payment row is locked, the amount must match what was ordered, and the invoice number is allocated in the same transaction as the "paid" flag.
//   * Delivering what was bought (plan, credits) is a separate, repeatable step (fulfil), so a failure part-way is finished by the next webhook retry, never lost or doubled.
const { Op } = require('sequelize');
const { sequelize, Organization, Plan, Feature, CreditPack, BillingProfile, BillingSubscription, BillingPayment, BillingInvoice, InvoiceCounter, BillingCreditNote, CreditNoteCounter, BillingWebhookEvent, CreditLot, SubscriptionTerm } = require('../models');
const AppError = require('../errors/AppError');
const env = require('../config/env');
const payments = require('./payments');
const credits = require('./credit.service');
const tax = require('./tax.service');
const pricingTerms = require('./pricing/terms');
const { assertMembership } = require('./organizationAccess.service');

const { MONTHS } = pricingTerms;
// Calendar months, clamped to the end of the target month: one month from 31 Jan is 28/29 Feb (plain setUTCMonth would roll over to 3 March and give days that were not paid for).
const addMonths = (d, n) => {
  const r = new Date(d.getTime()); const day = r.getUTCDate();
  r.setUTCDate(1); r.setUTCMonth(r.getUTCMonth() + n);
  r.setUTCDate(Math.min(day, new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate()));
  return r;
};
const clock = { now: () => new Date() };
const orgId = (v) => { const n = Number(v); if (!Number.isInteger(n) || n <= 0) throw new AppError('Workspace not found.', 404, 'NOT_FOUND'); return n; };
const log = (event, extra) => console.log(JSON.stringify({ event, ...extra }));

// ---- what is for sale --------------------------------------------------------------------------------------------------------------------------------
// A scheduled plan change is shown and charged from its moment on, not from the next background tick.
const applyScheduled = async () => { try { await require('./pricing/apply').applyDue(); } catch (err) { console.error('[pricing-apply]', err.message); } };

const catalog = async () => {
  await applyScheduled();
  const plans = await Plan.findAll({ where: { isActive: true, pricePaise: { [Op.ne]: null } }, order: [['pricePaise', 'ASC']] });
  const packs = await CreditPack.findAll({ where: { isActive: true }, order: [['pricePaise', 'ASC']] });
  const { topupValidDays } = await require('./pricing/resolver').rulesAt();
  return {
    currency: 'INR',
    gstPercent: env.seller.gstRatePercent,
    months: MONTHS,
    plans: plans.map((p) => ({
      slug: p.slug, name: p.name, pricePaise: p.pricePaise, monthlyCredits: p.monthlyCredits, limits: p.limits || null,
      terms: pricingTerms.termsOf(p).map((t) => ({ months: t.months, discountPercent: t.discountPercent, subtotalPaise: pricingTerms.subtotalPaise(p.pricePaise, t.months, t.discountPercent) })),
    })),
    packs: packs.map((k) => ({ slug: k.slug, credits: k.credits, pricePaise: k.pricePaise })),
    topupValidDays,
  };
};

// ---- billing details ----------------------------------------------------------------------------------------------------------------------------------
const getProfile = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return BillingProfile.findByPk(organizationId, { raw: true });
};
const saveProfile = async (organizationId, userId, input) => {
  await assertMembership(organizationId, userId, ['owner']);
  const gstin = tax.validateGstin(input.gstin, input.stateCode);
  const row = { organizationId: orgId(organizationId), legalName: input.legalName.trim(), gstin, stateCode: input.stateCode, address: input.address.trim(), email: input.email.trim() };
  await BillingProfile.upsert(row);
  return BillingProfile.findByPk(organizationId, { raw: true });
};

// ---- checkout -----------------------------------------------------------------------------------------------------------------------------------------
const assertSellerConfigured = () => {
  const s = env.seller;
  if (!s.name || !s.gstin || !s.address || !tax.STATE_CODE.test(s.stateCode)) throw new AppError('Billing is not set up yet.', 503, 'SELLER_NOT_CONFIGURED');
};

const priceItem = async ({ kind, item, months }) => {
  if (kind === 'plan') {
    if (!MONTHS.includes(months)) throw new AppError(`months must be one of ${MONTHS.join(', ')}.`, 422, 'VALIDATION_ERROR');
    const plan = await Plan.findOne({ where: { slug: item, isActive: true, pricePaise: { [Op.ne]: null } }, include: [{ model: Feature, as: 'features' }] });
    if (!plan) throw new AppError('That plan is not available.', 404, 'NOT_FOUND');
    const term = pricingTerms.termsOf(plan).find((t) => t.months === months);
    if (!term) throw new AppError(`That plan is not sold for ${months} month${months === 1 ? '' : 's'}.`, 422, 'VALIDATION_ERROR');
    const off = term.discountPercent ? ` (${term.discountPercent}% off)` : '';
    return { plan, discountPercent: term.discountPercent, subtotalPaise: pricingTerms.subtotalPaise(plan.pricePaise, months, term.discountPercent), description: `${plan.name} plan - ${months} month${months === 1 ? '' : 's'}${off}`, months, credits: null };
  }
  if (kind === 'topup') {
    const pack = await CreditPack.findOne({ where: { slug: item, isActive: true } });
    if (!pack) throw new AppError('That credit pack is not available.', 404, 'NOT_FOUND');
    return { pack, subtotalPaise: pack.pricePaise, description: `${pack.credits} AI credits`, months: null, credits: pack.credits };
  }
  throw new AppError('kind must be plan or topup.', 422, 'VALIDATION_ERROR');
};

// What buying this plan does to a plan the business already has paid for. There is no proration: switching to a DIFFERENT plan starts a fresh term from now, so the unused
// part of the current term and the unspent credits of the current plan are given up. That is allowed, but never silently: the buyer must acknowledge the exact amounts first.
const planChangeEffect = async (organizationId, planSlug) => {
  const sub = await BillingSubscription.findByPk(Number(organizationId));
  const now = clock.now();
  if (!sub || sub.status !== 'active' || sub.paidThrough <= now) return null;
  const [current, next] = await Promise.all([Plan.findByPk(sub.planId), Plan.findOne({ where: { slug: planSlug } })]);
  if (!current || !next || current.id === next.id) return null;
  const lots = await CreditLot.findAll({ where: { organizationId: Number(organizationId), source: 'plan', remaining: { [Op.gt]: 0 }, [Op.or]: [{ expiresAt: null }, { expiresAt: { [Op.gt]: now } }] }, attributes: ['remaining'] });
  return { currentPlan: current.slug, newPlan: next.slug, paidThrough: sub.paidThrough, daysRemaining: Math.max(0, Math.ceil((sub.paidThrough - now) / 86400000)), planCreditsRemaining: lots.reduce((n, l) => n + l.remaining, 0) };
};

const startCheckout = async (organizationId, userId, { kind, item, months = 1, acknowledgeForfeit = false }) => {
  await assertMembership(organizationId, userId, ['owner']);
  const provider = payments.get();
  assertSellerConfigured();
  const profile = await BillingProfile.findByPk(orgId(organizationId), { raw: true });
  if (!profile) throw new AppError('Add your billing details first.', 422, 'BILLING_PROFILE_REQUIRED');
  // record any price change first, so the purchase snapshot shows what this checkout showed (history only; the amount comes from priceItem as before)
  try { await require('./pricing/sync').mirror(); } catch (err) { console.error('[pricing-sync]', err.message); }
  const priced = await priceItem({ kind, item, months });
  let planTerms = null;
  if (kind === 'plan') try { planTerms = await require('./pricing/sync').checkoutSnapshot(priced.plan, { discountPercent: priced.discountPercent }); } catch (err) { console.error('[pricing-term]', err.message); }
  // how long bought credits stay valid is fixed at the checkout too, whatever the rule says by the time the money arrives
  if (kind === 'topup') try { planTerms = { kind: 'topup', topupValidDays: (await require('./pricing/resolver').rulesAt()).topupValidDays }; } catch (err) { console.error('[pricing-term]', err.message); }
  if (kind === 'plan' && !acknowledgeForfeit) {
    const effect = await planChangeEffect(organizationId, item);
    if (effect) throw new AppError(`Switching from ${effect.currentPlan} to ${effect.newPlan} starts a new term today. The ${effect.daysRemaining} day(s) left on your current term and ${effect.planCreditsRemaining} unspent plan credit(s) are not carried over. Confirm to continue.`, 409, 'PLAN_CHANGE_NEEDS_CONFIRMATION', effect);
  }
  const amounts = tax.computeGst({ subtotalPaise: priced.subtotalPaise, buyerStateCode: profile.stateCode, sellerStateCode: env.seller.stateCode, ratePercent: env.seller.gstRatePercent });
  const receipt = `o${organizationId}-${Date.now().toString(36)}`;
  const order = await provider.createOrder({ amountPaise: amounts.totalPaise, currency: 'INR', receipt, notes: { organizationId: String(organizationId), kind, item } });
  const payment = await BillingPayment.create({
    organizationId: Number(organizationId), createdBy: userId, provider: provider.name, providerOrderId: order.providerOrderId, kind, item,
    months: priced.months, credits: priced.credits, subtotalPaise: amounts.subtotalPaise, cgstPaise: amounts.cgstPaise, sgstPaise: amounts.sgstPaise, igstPaise: amounts.igstPaise,
    totalPaise: amounts.totalPaise, currency: 'INR', status: 'created', planTerms,
    buyer: { legalName: profile.legal_name || profile.legalName, gstin: profile.gstin, stateCode: profile.state_code || profile.stateCode, address: profile.address, email: profile.email, description: priced.description },
  });
  return { paymentId: payment.id, checkout: order.checkout, amounts: { subtotalPaise: amounts.subtotalPaise, cgstPaise: amounts.cgstPaise, sgstPaise: amounts.sgstPaise, igstPaise: amounts.igstPaise, totalPaise: amounts.totalPaise, currency: 'INR' }, description: priced.description };
};

// ---- settlement ---------------------------------------------------------------------------------------------------------------------------------------
const issueInvoice = async (payment, t) => {
  const issuedAt = clock.now();
  const fy = tax.financialYear(issuedAt);
  const counter = await InvoiceCounter.findByPk(fy, { transaction: t, lock: t.LOCK.UPDATE });
  const seq = counter.lastSeq + 1;
  await counter.update({ lastSeq: seq }, { transaction: t });
  const number = `${env.invoicePrefix || 'INV'}/${fy}/${String(seq).padStart(6, '0')}`;
  const s = env.seller;
  const document = {
    number, issuedAt: issuedAt.toISOString(), currency: payment.currency,
    seller: { name: s.name, gstin: s.gstin, stateCode: s.stateCode, address: s.address, email: s.email },
    buyer: { name: payment.buyer.legalName, gstin: payment.buyer.gstin || null, stateCode: payment.buyer.stateCode, address: payment.buyer.address, email: payment.buyer.email },
    placeOfSupply: payment.buyer.stateCode,
    line: { description: payment.buyer.description, sac: s.sac, quantity: 1, taxableValuePaise: payment.subtotalPaise },
    tax: { ratePercent: s.gstRatePercent, cgstPaise: payment.cgstPaise, sgstPaise: payment.sgstPaise, igstPaise: payment.igstPaise, intraState: payment.igstPaise === 0 },
    totalPaise: payment.totalPaise,
    payment: { provider: payment.provider, orderId: payment.providerOrderId, paymentId: payment.providerPaymentId },
  };
  return BillingInvoice.create({ organizationId: payment.organizationId, paymentId: payment.id, number, issuedAt, totalPaise: payment.totalPaise, document }, { transaction: t });
};

// Marks a payment paid (once), issues its invoice, then delivers it. Returns { status } of the payment afterwards.
const settle = async (paymentId, { providerPaymentId, amountPaise = null }) => {
  await InvoiceCounter.findOrCreate({ where: { financialYear: tax.financialYear(clock.now()) }, defaults: { lastSeq: 0 } }).catch((e) => { if (e.name !== 'SequelizeUniqueConstraintError') throw e; }); // outside the transaction: a duplicate insert inside one can deadlock racers
  const result = await sequelize.transaction(async (t) => {
    const payment = await BillingPayment.findByPk(paymentId, { transaction: t, lock: t.LOCK.UPDATE });
    if (!payment) throw new AppError('Payment not found.', 404, 'NOT_FOUND');
    if (payment.status === 'paid' || payment.status === 'refunded') return { payment, changed: false };
    if (amountPaise !== null && amountPaise !== payment.totalPaise) {
      await payment.update({ status: 'mismatch', providerPaymentId }, { transaction: t });
      log('payment_amount_mismatch', { paymentId: String(payment.id), expected: payment.totalPaise, received: amountPaise });
      return { payment, changed: false };
    }
    if (payment.status === 'mismatch') return { payment, changed: false }; // 'expired' is NOT final: a late capture of a checkout we gave up on is still real money, so it is honoured
    await payment.update({ status: 'paid', providerPaymentId, paidAt: clock.now() }, { transaction: t });
    await issueInvoice(payment, t);
    return { payment, changed: true };
  });
  if (result.payment.status === 'paid') await fulfil(result.payment.id);
  return { status: (await BillingPayment.findByPk(paymentId, { attributes: ['status'] })).status };
};

// Delivers what a paid payment bought. Repeatable: every step is keyed by the payment, so running it twice (or after a crash half-way) delivers once.
const fulfil = async (paymentId) => {
  const pricing = require('./pricing/sync');
  // an older purchase still without a snapshot is recorded first (a problem here never stops a delivery)
  try { const p = await BillingPayment.findByPk(paymentId); if (p && p.kind === 'plan' && p.status === 'paid' && !p.fulfilledAt) await pricing.captureEarlier(p); } catch (err) { console.error('[pricing-term]', err.message); }
  // step A: the term / plan itself (database only), under the payment's lock
  const todo = await sequelize.transaction(async (t) => {
    const payment = await BillingPayment.findByPk(paymentId, { transaction: t, lock: t.LOCK.UPDATE });
    if (!payment || payment.status !== 'paid' || payment.fulfilledAt) return null;
    if (payment.kind === 'plan') {
      const plan = await Plan.findOne({ where: { slug: payment.item }, transaction: t });
      const now = clock.now();
      const sub = await BillingSubscription.findByPk(payment.organizationId, { transaction: t, lock: t.LOCK.UPDATE });
      if (!sub || sub.lastPaymentId !== payment.id) {
        const sameLive = sub && sub.status === 'active' && sub.planId === plan.id && sub.paidThrough > now;
        const startsAt = sameLive ? sub.paidThrough : now;
        const paidThrough = addMonths(startsAt, payment.months);
        const row = { organizationId: payment.organizationId, planId: plan.id, status: 'active', paidThrough, lastPaymentId: payment.id };
        if (sub) await sub.update(row, { transaction: t }); else await BillingSubscription.create(row, { transaction: t });
        await Organization.update({ planId: plan.id }, { where: { id: payment.organizationId }, transaction: t });
        // what was bought is recorded together with the term itself, so the credits below are already the bought ones
        try { await pricing.writeAtDelivery(payment, { planId: plan.id, startsAt, endsAt: paidThrough }, t); } catch (err) {
          if (['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT'].includes(err.parent?.code)) throw err; // the database gave up the whole transaction: the delivery is retried
          console.error('[pricing-term]', err.message); // picked up later by the sync
        }
      }
    }
    return payment;
  });
  if (!todo) return false;
  // step B: credits (their own keyed, locked transactions)
  if (todo.kind === 'plan') await credits.syncPlanCredits(todo.organizationId);
  else {
    // what the checkout showed; a checkout from before that was kept uses the rule in force when it was opened
    const validDays = todo.planTerms?.topupValidDays || (await require('./pricing/resolver').rulesAt(todo.createdAt)).topupValidDays;
    await credits.grant({ organizationId: todo.organizationId, source: 'topup', amount: todo.credits, expiresAt: new Date(clock.now().getTime() + validDays * 86400000), idempotencyKey: `topup:payment:${todo.id}`, note: `credit pack purchase (payment ${todo.id})` });
  }
  // step C
  await BillingPayment.update({ fulfilledAt: clock.now() }, { where: { id: todo.id, fulfilledAt: null } });
  log('payment_fulfilled', { paymentId: String(todo.id), kind: todo.kind });
  // a snapshot of what was bought, for the prepaid price protection; a problem here must never undo a delivered purchase (the sync picks it up later)
  try {
    await pricing.mirror();
    await pricing.captureForPayment(todo.id);
  } catch (err) { console.error('[pricing-term]', err.message); }
  try { await require('./billingNotify.service').receipt(todo.id); } catch (err) { /* a receipt problem must never undo or fail a delivered purchase */ }
  return true;
};

// The browser says "I paid", with the provider's signature proving it. Instant, but the webhook is what we rely on if this never arrives.
const confirmCheckout = async (organizationId, userId, { orderId, paymentId, signature }) => {
  await assertMembership(organizationId, userId, ['owner']);
  const provider = payments.get();
  const payment = await BillingPayment.findOne({ where: { organizationId: Number(organizationId), provider: provider.name, providerOrderId: String(orderId) } });
  if (!payment) throw new AppError('Payment not found.', 404, 'NOT_FOUND');
  if (!provider.verifyCheckout({ orderId, paymentId, signature })) throw new AppError('The payment could not be verified.', 400, 'INVALID_SIGNATURE');
  // The signature only proves the browser's callback is genuine. Ask the provider what really happened: only a captured payment, on this order, for exactly this amount, is settled here.
  // Anything else is left pending for the signed webhook (or the recovery sweep) to settle, so a redirect alone can never grant anything.
  const remote = await provider.fetchPayment(String(paymentId), { orderId: String(orderId) });
  if (remote.orderId !== payment.providerOrderId || (remote.currency && remote.currency !== payment.currency)) {
    log('payment_confirm_order_mismatch', { paymentId: String(payment.id) });
    throw new AppError('The payment could not be verified.', 400, 'INVALID_SIGNATURE');
  }
  if (remote.status !== 'captured') return { status: (await BillingPayment.findByPk(payment.id, { attributes: ['status'] })).status }; // authorized / created: wait for capture
  const { status } = await settle(payment.id, { providerPaymentId: String(paymentId), amountPaise: remote.amountPaise });
  return { status };
};

// ---- webhooks -----------------------------------------------------------------------------------------------------------------------------------------
const handleWebhook = async (providerName, raw, headers) => {
  let provider;
  try { provider = payments.get(providerName); } catch { throw new AppError('Not found.', 404, 'NOT_FOUND'); }
  if (!Buffer.isBuffer(raw)) throw new AppError('Bad request.', 400, 'BAD_REQUEST');
  let event;
  try { event = provider.parseWebhook(raw, headers); } catch { throw new AppError('Bad request.', 400, 'BAD_REQUEST'); }
  if (!event) throw new AppError('Invalid signature.', 400, 'INVALID_SIGNATURE'); // nothing is read from an unsigned body
  if (!event.id) throw new AppError('Bad request.', 400, 'BAD_REQUEST');

  let row;
  try { row = await BillingWebhookEvent.create({ provider: provider.name, eventId: String(event.id).slice(0, 120), type: String(event.type).slice(0, 60), outcome: 'received' }); }
  catch (err) {
    if (err.name !== 'SequelizeUniqueConstraintError') throw err;
    row = await BillingWebhookEvent.findOne({ where: { provider: provider.name, eventId: String(event.id).slice(0, 120) } });
    if (row.outcome === 'processed' || row.outcome === 'ignored') return { duplicate: true };
    // earlier attempt failed part-way: do it again (everything below is idempotent)
  }
  try {
    const payment = event.orderId ? await BillingPayment.findOne({ where: { provider: provider.name, providerOrderId: String(event.orderId) } }) : null;
    let outcome = 'ignored';
    if (payment) {
      if (event.type === 'payment.captured') {
        const r = await settle(payment.id, { providerPaymentId: String(event.paymentId), amountPaise: event.amountPaise });
        outcome = r.status === 'mismatch' ? 'review' : 'processed'; // a wrong amount grants nothing and waits for a person
      }
      else if (event.type === 'payment.failed') { await BillingPayment.update({ status: 'failed' }, { where: { id: payment.id, status: 'created' } }); outcome = 'processed'; }
    }
    if (event.type === 'payment.refunded' && event.paymentId) {
      const byPay = await BillingPayment.findOne({ where: { provider: provider.name, providerPaymentId: String(event.paymentId) } });
      // Notifications can arrive out of order: a refund can be heard before the payment it refunds has been settled here. Saying "done" would drop it for good, so ask the provider
      // to send it again (5xx) for a while; after that it is kept for a person (and the reconciliation report shows the refund as not recorded).
      if (!byPay) {
        if (Date.now() - new Date(row.createdAt).getTime() < 2 * 3600000) throw new AppError('The payment this refund belongs to is not settled yet.', 503, 'RETRY_LATER');
        outcome = 'review';
      }
      if (byPay) {
        const r = await refund(byPay.id, { amountPaise: event.refundAmountPaise, eventId: event.id });
        // A refund of only PART of the payment gets its credit note, but taking credits back or ending a term is a person's decision, so it is flagged for review.
        if (r && r.partial) { outcome = 'review'; if (!r.done) log('refund_partial_needs_review', { paymentId: byPay.id, invalid: !!r.invalid }); } else outcome = 'processed';
      }
    }
    await row.update({ outcome });
    return { duplicate: false, outcome };
  } catch (err) {
    await row.update({ outcome: 'failed' }).catch(() => {});
    throw err; // a 5xx makes the provider retry
  }
};

// A refunded payment: the GST credit note is issued with it (a tax invoice cannot just be cancelled), top-up credits are taken back (as far as they are still there),
// and a plan term ends (an early renewal that is refunded leaves the term before it as it was). Only a refund of the WHOLE payment is handled here; for a partial one nothing changes and { partial: true } comes back for a person to deal with.
// How much of an invoice a refund of `amount` (GST included) gives back. Tax is shared out in proportion and the taxable value is whatever is left, so the parts always add up
// to the refunded amount to the paisa. When the refund finishes the invoice off, it is exactly what remains after the earlier credit notes.
const refundParts = (inv, earlier, amount) => {
  const total = inv.totalPaise;
  const done = earlier.reduce((a, n) => ({ cgst: a.cgst + n.tax.cgstPaise, sgst: a.sgst + n.tax.sgstPaise, igst: a.igst + n.tax.igstPaise, total: a.total + n.totalPaise }), { cgst: 0, sgst: 0, igst: 0, total: 0 });
  if (done.total + amount === total) {
    const cgst = inv.tax.cgstPaise - done.cgst; const sgst = inv.tax.sgstPaise - done.sgst; const igst = inv.tax.igstPaise - done.igst;
    return { cgstPaise: cgst, sgstPaise: sgst, igstPaise: igst, taxableValuePaise: amount - cgst - sgst - igst, totalPaise: amount };
  }
  const part = (v) => Math.round((v * amount) / total);
  const cgst = part(inv.tax.cgstPaise); const sgst = part(inv.tax.sgstPaise); const igst = part(inv.tax.igstPaise);
  return { cgstPaise: cgst, sgstPaise: sgst, igstPaise: igst, taxableValuePaise: amount - cgst - sgst - igst, totalPaise: amount };
};

const issueCreditNote = async (payment, invoice, t, amount = payment.totalPaise, sourceEvent = null) => {
  const issuedAt = clock.now();
  const fy = tax.financialYear(issuedAt);
  const counter = await CreditNoteCounter.findByPk(fy, { transaction: t, lock: t.LOCK.UPDATE });
  const seq = counter.lastSeq + 1;
  await counter.update({ lastSeq: seq }, { transaction: t });
  const number = `CN/${fy}/${String(seq).padStart(6, '0')}`;
  const inv = invoice.document;
  const earlier = (await BillingCreditNote.findAll({ where: { paymentId: payment.id }, transaction: t })).map((n) => n.document);
  const parts = refundParts(inv, earlier, amount);
  const partial = amount !== inv.totalPaise;
  const document = {
    type: 'credit_note', number, issuedAt: issuedAt.toISOString(), currency: inv.currency,
    seller: inv.seller, buyer: inv.buyer, placeOfSupply: inv.placeOfSupply,
    against: { number: inv.number, issuedAt: inv.issuedAt },
    reason: partial ? 'Part of the payment refunded' : 'Payment refunded',
    partial,
    line: { ...inv.line, taxableValuePaise: parts.taxableValuePaise },
    tax: { ...inv.tax, cgstPaise: parts.cgstPaise, sgstPaise: parts.sgstPaise, igstPaise: parts.igstPaise },
    totalPaise: parts.totalPaise,
    payment: inv.payment,
  };
  return BillingCreditNote.create({ organizationId: payment.organizationId, invoiceId: invoice.id, paymentId: payment.id, number, issuedAt, totalPaise: amount, sourceEvent, document }, { transaction: t });
};

// Refunds made before credit notes existed (or whose note failed to save) have none. Issues the missing ones, oldest first, so the numbers follow the order of refunds. Safe to repeat.
const backfillCreditNotes = async () => {
  await CreditNoteCounter.findOrCreate({ where: { financialYear: tax.financialYear(clock.now()) }, defaults: { lastSeq: 0 } }).catch((e) => { if (e.name !== 'SequelizeUniqueConstraintError') throw e; });
  const refunded = await BillingPayment.findAll({ where: { status: 'refunded' }, order: [['id', 'ASC']], limit: 1000 });
  let issued = 0;
  for (const p of refunded) {
    const made = await sequelize.transaction(async (t) => {
      await BillingPayment.findByPk(p.id, { transaction: t, lock: t.LOCK.UPDATE });
      if (await BillingCreditNote.findOne({ where: { paymentId: p.id }, transaction: t })) return false;
      const invoice = await BillingInvoice.findOne({ where: { paymentId: p.id }, transaction: t });
      if (!invoice) return false;
      await issueCreditNote(p, invoice, t);
      return true;
    });
    if (made) issued += 1;
  }
  return { issued };
};

// A refund. Every refund of money gets its own credit note (GST). When the refunds add up to the whole payment, the payment is marked refunded, a plan term ends and top-up credits are
// taken back as far as they are still there. A refund of only PART of the payment issues its note and changes nothing else: whether to take credits back or end the term is a person's
// decision, so it comes back as { partial: true } and is flagged for review. Without an amount the whole remaining payment is refunded.
const refund = async (paymentId, { amountPaise = null, eventId = null } = {}) => {
  await require('./pricing/sync').captureForPayment(paymentId).catch((err) => console.error('[pricing-term]', err.message)); // which days this purchase covers, in case that was missed
  await CreditNoteCounter.findOrCreate({ where: { financialYear: tax.financialYear(clock.now()) }, defaults: { lastSeq: 0 } }).catch((e) => { if (e.name !== 'SequelizeUniqueConstraintError') throw e; }); // outside the transaction, like invoices
  const result = await sequelize.transaction(async (t) => {
    const p = await BillingPayment.findByPk(paymentId, { transaction: t, lock: t.LOCK.UPDATE });
    if (p && eventId && await BillingCreditNote.findOne({ where: { sourceEvent: String(eventId).slice(0, 120) }, transaction: t })) return { done: true, full: p.status === 'refunded' }; // this very notification was already applied
    if (!p || p.status !== 'paid') return null;
    const invoice = await BillingInvoice.findOne({ where: { paymentId: p.id }, transaction: t });
    const already = (await BillingCreditNote.findAll({ where: { paymentId: p.id }, attributes: ['totalPaise'], transaction: t })).reduce((n, r) => n + r.totalPaise, 0);
    const amount = amountPaise == null ? p.totalPaise - already : amountPaise;
    if (!Number.isInteger(amount) || amount <= 0 || already + amount > p.totalPaise) return { invalid: true };
    if (invoice) await issueCreditNote(p, invoice, t, amount, eventId ? String(eventId).slice(0, 120) : null);
    if (already + amount < p.totalPaise) return { partial: true };
    await p.update({ status: 'refunded' }, { transaction: t });
    if (p.kind === 'plan') {
      const sub = await BillingSubscription.findByPk(p.organizationId, { transaction: t, lock: t.LOCK.UPDATE });
      if (sub && sub.lastPaymentId === p.id) await endLastPurchase(sub, p, t);
    }
    return { payment: p };
  });
  if (!result) return false;
  if (result.done) return result.full ? true : { partial: true, done: true };
  if (result.invalid) return { partial: true, invalid: true };
  if (result.partial) return { partial: true };
  const changed = result.payment;
  if (changed.kind === 'plan') await credits.syncPlanCredits(changed.organizationId);
  else await credits.revokeLot(changed.organizationId, `topup:payment:${changed.id}`, 'payment refunded');
  try { await require('./billingNotify.service').creditNote(changed.id); } catch (err) { console.error(JSON.stringify({ event: 'credit_note_email_failed', paymentId: changed.id, errorType: err && err.name })); }
  return true;
};

// The newest purchase was refunded. If it was an early renewal, what was paid for before it is still the customer's: the subscription goes back to ending where the
// renewal began. Otherwise it ends now.
const endLastPurchase = async (sub, payment, t) => {
  const where = { organizationId: sub.organizationId, planId: sub.planId };
  const term = await SubscriptionTerm.findOne({ where: { ...where, paymentId: payment.id, source: 'purchase' }, transaction: t });
  let end = term ? term.startsAt : addMonths(sub.paidThrough, -payment.months);
  // the purchase before it may have been refunded as well
  for (let before = true; before;) {
    before = await SubscriptionTerm.findOne({ where: { ...where, endsAt: end, paymentId: { [Op.ne]: null } }, order: [['id', 'DESC']], transaction: t });
    if (before && await BillingPayment.findOne({ where: { id: before.paymentId, status: 'refunded' }, attributes: ['id'], transaction: t })) end = before.startsAt;
    else before = null;
  }
  if (end <= clock.now()) return lapse(sub, t);
  const kept = await BillingPayment.findOne({ where: { organizationId: sub.organizationId, kind: 'plan', status: 'paid', id: { [Op.ne]: payment.id } }, order: [['paidAt', 'DESC'], ['id', 'DESC']], transaction: t });
  return sub.update({ paidThrough: end, lastPaymentId: kept ? kept.id : null }, { transaction: t });
};

// ---- lapse --------------------------------------------------------------------------------------------------------------------------------------------
const lapse = async (sub, t) => {
  const trial = await Plan.findOne({ where: { slug: 'trial' }, transaction: t });
  await sub.update({ status: 'expired', paidThrough: sub.paidThrough < clock.now() ? sub.paidThrough : clock.now() }, { transaction: t });
  if (trial) await Organization.update({ planId: trial.id }, { where: { id: sub.organizationId, planId: sub.planId }, transaction: t }); // only if they are still on the plan that lapsed
};

// Housekeeping: terms that have run out drop to the trial plan; checkouts nobody completed within a day are closed. Safe to repeat.
const sweep = async () => {
  const due = await BillingSubscription.findAll({ where: { status: 'active', paidThrough: { [Op.lt]: clock.now() } }, limit: 500 });
  for (const sub of due) {
    await sequelize.transaction(async (t) => {
      const s = await BillingSubscription.findByPk(sub.organizationId, { transaction: t, lock: t.LOCK.UPDATE });
      if (s && s.status === 'active' && s.paidThrough < clock.now()) await lapse(s, t);
    });
    await credits.syncPlanCredits(sub.organizationId);
  }
  // Recovery: a payment marked paid whose delivery never finished (crash or error between the two commits) is delivered again; fulfil is keyed, so repeating is safe.
  let recovered = 0;
  const stuck = await BillingPayment.findAll({ where: { status: 'paid', fulfilledAt: null, paidAt: { [Op.lt]: new Date(clock.now().getTime() - 5 * 60000) } }, order: [['paidAt', 'ASC']], limit: 100, attributes: ['id'] });
  for (const p of stuck) {
    try { if (await fulfil(p.id)) recovered += 1; } catch (err) { console.error(JSON.stringify({ event: 'payment_recovery_failed', paymentId: String(p.id), errorType: err && err.name })); }
  }
  // Same for refunds: the payment is marked refunded in one commit and the credits are taken back after it. Repeating the take-back is a no-op once done.
  let refundsReapplied = 0;
  const refunded = await BillingPayment.findAll({ where: { status: 'refunded', updatedAt: { [Op.gt]: new Date(clock.now().getTime() - 7 * 86400000) } }, limit: 200, attributes: ['id', 'kind', 'organizationId'] });
  for (const p of refunded) {
    try {
      if (p.kind === 'plan') await credits.syncPlanCredits(p.organizationId);
      else refundsReapplied += (await credits.revokeLot(p.organizationId, `topup:payment:${p.id}`, 'payment refunded')) > 0 ? 1 : 0;
    } catch (err) { console.error(JSON.stringify({ event: 'refund_recovery_failed', paymentId: String(p.id), errorType: err && err.name })); }
  }
  const [stale] = await BillingPayment.update({ status: 'expired' }, { where: { status: 'created', createdAt: { [Op.lt]: new Date(clock.now().getTime() - 24 * 3600000) } } });
  return { lapsed: due.length, expiredCheckouts: stale, recovered, refundsReapplied };
};

// ---- reading ------------------------------------------------------------------------------------------------------------------------------------------
const overview = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const [profile, sub, org, cat] = await Promise.all([
    BillingProfile.findByPk(Number(organizationId), { raw: true }),
    BillingSubscription.findByPk(Number(organizationId)),
    Organization.findByPk(Number(organizationId), { attributes: ['id', 'planId'] }),
    catalog(),
  ]);
  const plan = org && org.planId ? await Plan.findByPk(org.planId) : null;
  return {
    profile,
    plan: plan ? { slug: plan.slug, name: plan.name } : null,
    subscription: sub ? { plan: (await Plan.findByPk(sub.planId)).slug, status: sub.status, paidThrough: sub.paidThrough } : null,
    paymentsEnabled: env.payments.provider !== 'none',
    sellerStateCode: env.seller.stateCode || null,
    payments: await recentPayments(organizationId),
    catalog: cat,
  };
};
const recentPayments = async (organizationId) => {
  const rows = await BillingPayment.findAll({ where: { organizationId: Number(organizationId), status: { [Op.ne]: 'created' } }, order: [['id', 'DESC']], limit: 20 });
  const invoices = rows.length ? await BillingInvoice.findAll({ where: { paymentId: rows.map((r) => r.id) }, attributes: ['id', 'paymentId', 'number'] }) : [];
  const byPayment = new Map(invoices.map((i) => [String(i.paymentId), i]));
  const notes = rows.length ? await BillingCreditNote.findAll({ where: { paymentId: rows.map((r) => r.id) }, attributes: ['id', 'paymentId', 'number'] }) : [];
  const noteBy = new Map(notes.map((n) => [String(n.paymentId), n]));
  return rows.map((r) => ({ id: r.id, kind: r.kind, item: r.item, months: r.months, credits: r.credits, status: r.status, totalPaise: r.totalPaise, createdAt: r.createdAt, paidAt: r.paidAt, invoiceId: byPayment.get(String(r.id))?.id || null, invoiceNumber: byPayment.get(String(r.id))?.number || null, creditNoteId: noteBy.get(String(r.id))?.id || null, creditNoteNumber: noteBy.get(String(r.id))?.number || null }));
};
const listInvoices = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const rows = await BillingInvoice.findAll({ where: { organizationId: Number(organizationId) }, order: [['id', 'DESC']], limit: 100 });
  return rows.map((r) => ({ id: r.id, number: r.number, issuedAt: r.issuedAt, totalPaise: r.totalPaise, description: r.document.line.description }));
};
const getInvoice = async (organizationId, userId, invoiceId) => {
  await assertMembership(organizationId, userId);
  if (!/^\d+$/.test(String(invoiceId))) throw new AppError('Invoice not found.', 404, 'NOT_FOUND');
  const inv = await BillingInvoice.findOne({ where: { id: invoiceId, organizationId: Number(organizationId) } });
  if (!inv) throw new AppError('Invoice not found.', 404, 'NOT_FOUND');
  return inv.document;
};

const listCreditNotes = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const rows = await BillingCreditNote.findAll({ where: { organizationId: Number(organizationId) }, order: [['id', 'DESC']], limit: 100 });
  return rows.map((r) => ({ id: r.id, number: r.number, issuedAt: r.issuedAt, totalPaise: r.totalPaise, against: r.document.against.number }));
};
const getCreditNote = async (organizationId, userId, id) => {
  await assertMembership(organizationId, userId);
  if (!/^\d+$/.test(String(id))) throw new AppError('Credit note not found.', 404, 'NOT_FOUND');
  const row = await BillingCreditNote.findOne({ where: { id, organizationId: Number(organizationId) } });
  if (!row) throw new AppError('Credit note not found.', 404, 'NOT_FOUND');
  return row.document;
};
const getCreditNoteRendered = async (organizationId, userId, id, format) => {
  const doc = await getCreditNote(organizationId, userId, id);
  const render = require('./invoiceRender.service');
  return format === 'pdf' ? { type: 'application/pdf', body: await render.pdf(doc), filename: `${doc.number.replace(/\//g, '-')}.pdf` } : { type: 'text/html; charset=utf-8', body: render.html(doc), filename: null };
};

// One invoice's frozen document; the renderers draw it.
const getInvoiceRendered = async (organizationId, userId, invoiceId, format) => {
  const doc = await getInvoice(organizationId, userId, invoiceId);
  const render = require('./invoiceRender.service');
  return format === 'pdf' ? { type: 'application/pdf', body: await render.pdf(doc), filename: `${doc.number.replace(/\//g, '-')}.pdf` } : { type: 'text/html; charset=utf-8', body: render.html(doc), filename: null };
};

module.exports = { addMonths, backfillCreditNotes, listCreditNotes, getCreditNote, getCreditNoteRendered, getInvoiceRendered, clock, catalog, getProfile, saveProfile, startCheckout, confirmCheckout, handleWebhook, settle, fulfil, refund, sweep, overview, listInvoices, getInvoice };
