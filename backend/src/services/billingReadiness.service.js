// "Is it safe to take money?" and "is this business safe to switch to enforce?" - answered from the real configuration and data, never by guessing.
// Reports findings only; changes nothing. No secret value is ever included in a finding (only whether it is set).
const { Op } = require('sequelize');
const defaultEnv = require('../config/env');
const tax = require('./tax.service');
const credits = require('./credit.service');
const { Plan, CreditPack, CreditAction, Organization, BillingAccount } = require('../models');

const item = (level, id, text) => ({ level, id, text });

// Configuration checks (pure: pass any env-shaped object).
const configFindings = (cfg = defaultEnv) => {
  const out = [];
  const prod = cfg.nodeEnv === 'production';
  const p = cfg.payments;
  const s = cfg.seller;
  if (p.provider === 'none') out.push(item('warn', 'provider', 'PAYMENT_PROVIDER is "none": checkout is closed. Fine until you are ready to take payment.'));
  else if (p.provider === 'fake') out.push(item(prod ? 'fail' : 'warn', 'provider', 'PAYMENT_PROVIDER is "fake": it accepts any payment. Only for tests and local use.'));
  else out.push(item('ok', 'provider', 'PAYMENT_PROVIDER is razorpay.'));
  if (p.provider === 'razorpay') {
    out.push(p.razorpayKeyId && p.razorpayKeySecret ? item('ok', 'razorpay-keys', 'Razorpay key id and secret are set.') : item('fail', 'razorpay-keys', 'RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are not both set.'));
    out.push(p.razorpayWebhookSecret ? item('ok', 'webhook-secret', 'Razorpay webhook secret is set.') : item('fail', 'webhook-secret', 'RAZORPAY_WEBHOOK_SECRET is not set: payments that complete after the browser closes would never be applied.'));
    if (prod && /^rzp_test_/.test(p.razorpayKeyId || '')) out.push(item('fail', 'razorpay-live', 'Production is using a Razorpay TEST key id (rzp_test_...). Real customers could not pay.'));
    if (!prod && /^rzp_live_/.test(p.razorpayKeyId || '')) out.push(item('warn', 'razorpay-live', 'A LIVE Razorpay key is configured outside production.'));
  }
  const sellerMissing = ['name', 'gstin', 'address', 'stateCode'].filter((k) => !s[k]);
  if (sellerMissing.length) out.push(item(p.provider === 'none' ? 'warn' : 'fail', 'seller', `Seller details missing: ${sellerMissing.map((k) => ({ name: 'SELLER_LEGAL_NAME', gstin: 'SELLER_GSTIN', address: 'SELLER_ADDRESS', stateCode: 'SELLER_STATE_CODE' }[k])).join(', ')}. Invoices cannot be issued.`));
  else {
    let gstinOk = true;
    try { tax.validateGstin(s.gstin, s.stateCode); } catch { gstinOk = false; }
    out.push(gstinOk && tax.STATE_CODE.test(s.stateCode) ? item('ok', 'seller', 'Seller details are complete and the GSTIN matches the state code.') : item('fail', 'seller', 'SELLER_GSTIN is not a valid GSTIN, or does not start with SELLER_STATE_CODE.'));
  }
  if (!Number.isFinite(s.gstRatePercent) || s.gstRatePercent < 0 || s.gstRatePercent > 28) out.push(item('fail', 'gst-rate', `GST_RATE_PERCENT looks wrong (${s.gstRatePercent}).`));
  if (cfg.email.provider === 'console') out.push(item(prod ? 'fail' : 'warn', 'email', 'EMAIL_PROVIDER is "console": receipts, reminders and low-balance emails are not delivered.'));
  else out.push(item('ok', 'email', `Emails go out through ${cfg.email.provider}.`));
  if (prod && !/^https:\/\//.test(cfg.clientUrl || '')) out.push(item('fail', 'client-url', 'CLIENT_URL is not https: email links and the payment page need it.'));
  if (!cfg.billing.systemAiDailyCap) out.push(item('warn', 'system-cap', 'SYSTEM_AI_DAILY_CAP is not set: background upkeep has no daily limit per business.'));
  out.push(item('ok', 'default-mode', `New businesses start in "${cfg.billing.defaultMode}" mode.`));
  return out;
};

// Data checks (read the database).
const dataFindings = async () => {
  const out = [];
  const plans = await Plan.findAll({ where: { isActive: true } });
  const unpriced = plans.filter((x) => x.pricePaise == null && !['trial', 'growth'].includes(x.slug) /* growth is the legacy plan: kept for existing businesses, deliberately not for sale */ && x.monthlyCredits > 0 && x.billingPeriod === 'monthly');
  out.push(unpriced.length ? item('warn', 'plan-prices', `Plans with credits but no price (cannot be bought): ${unpriced.map((x) => x.slug).join(', ')}.`) : item('ok', 'plan-prices', 'Every paid plan has a price.'));
  const placeholder = [999, 2999, 9999];
  const looksSeed = plans.filter((x) => placeholder.includes(x.pricePaise / 100 | 0) && x.pricePaise % 100 === 0 && ['starter', 'pro', 'agency'].includes(x.slug));
  if (looksSeed.length) out.push(item('warn', 'seed-prices', `These plans still have the placeholder prices the system shipped with: ${looksSeed.map((x) => x.slug).join(', ')}. Confirm or change them.`));
  const packs = await CreditPack.findAll({ where: { isActive: true } });
  out.push(packs.length ? item('ok', 'packs', `${packs.length} credit pack(s) on sale.`) : item('warn', 'packs', 'No credit packs are on sale.'));
  const provisional = await CreditAction.count({ where: { provisional: true } });
  out.push(provisional ? item('warn', 'action-prices', `${provisional} action price(s) are still provisional. Set them from the usage report before charging.`) : item('ok', 'action-prices', 'All action prices are confirmed.'));
  const trial = plans.find((x) => x.slug === 'trial');
  out.push(trial ? item('ok', 'trial', 'The Trial plan exists.') : item('fail', 'trial', 'There is no active Trial plan: lapsed plans have nothing to fall back to.'));
  return out;
};

const summarise = (items) => ({ ok: !items.some((i) => i.level === 'fail'), failures: items.filter((i) => i.level === 'fail').length, warnings: items.filter((i) => i.level === 'warn').length, items });
const preflight = async (cfg = defaultEnv) => summarise([...configFindings(cfg), ...await dataFindings()]);

// Can this business be switched to "enforce" without locking it out? It must already be measuring (shadow), have a plan, and have credits to spend.
const enforceReadiness = async (organizationId) => {
  const org = await Organization.findByPk(Number(organizationId), { attributes: ['id'] });
  if (!org) return { ready: false, reasons: ['No such business.'] };
  const reasons = [];
  const bal = await credits.balance(Number(organizationId));
  if (!bal.enabled) reasons.push('Billing is off for this business. Put it in "shadow" first so credits are granted and usage is priced.');
  else {
    if (!bal.plan) reasons.push('It has no plan (and no free comp), so it would have no credits at all.');
    if (!(bal.balance > 0)) reasons.push('Its credit balance is 0, so every paid action would be refused at once.');
  }
  return { ready: reasons.length === 0, reasons, balance: bal.enabled ? bal.balance : null };
};

// Where every business stands.
const rolloutStatus = async () => {
  const rows = await BillingAccount.findAll({ attributes: ['organizationId', 'mode'] });
  const total = await Organization.count();
  const byMode = { off: 0, shadow: 0, enforce: 0 };
  const explicit = new Map(rows.map((r) => [r.organizationId, r.mode]));
  for (const [, m] of explicit) if (m !== 'default') byMode[m] += 1;
  const defaults = total - [...explicit.values()].filter((m) => m !== 'default').length;
  byMode[defaultEnv.billing.defaultMode] += defaults;
  return { totalBusinesses: total, defaultMode: defaultEnv.billing.defaultMode, byMode, explicit: rows.filter((r) => r.mode !== 'default').map((r) => ({ organizationId: r.organizationId, mode: r.mode })) };
};

// Switch one business, refusing "enforce" for one that would be locked out unless forced.
const switchMode = async (organizationId, mode, { force = false } = {}) => {
  if (mode === 'enforce' && !force) {
    const r = await enforceReadiness(organizationId);
    if (!r.ready) return { changed: false, reasons: r.reasons };
  }
  await credits.setMode(Number(organizationId), mode);
  return { changed: true, mode };
};

module.exports = { configFindings, dataFindings, preflight, enforceReadiness, rolloutStatus, switchMode };
