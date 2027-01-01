// "Is it safe to take money?" and "is this business safe to switch to enforce?" - answered from the real configuration and data, never by guessing.
// Reports findings only; changes nothing. No secret value is ever included in a finding (only whether it is set).
const { Op } = require('sequelize');
const defaultEnv = require('../config/env');
const tax = require('./tax.service');
const credits = require('./credit.service');
const fs = require('fs');
const path = require('path');
const { Plan, CreditPack, CreditAction, Organization, BillingAccount, AdminAuditLog, sequelize } = require('../models');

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
  if (prod && !cfg.encryptionKey) out.push(item('fail', 'encryption-key', 'ENCRYPTION_KEY is not set: stored provider tokens would not be protected.'));
  if (cfg.encryptionKey && !/^[0-9a-f]{64}$/i.test(cfg.encryptionKey)) out.push(item('fail', 'encryption-key-format', 'ENCRYPTION_KEY is not 64 hex characters, so no provider token can be stored.'));
  if (String(cfg.encryptionPreviousKeys || '').trim()) out.push(item('warn', 'encryption-rotation', 'ENCRYPTION_PREVIOUS_KEYS is set: a key rotation is in progress. Run node scripts/rotate-encryption-key.js --apply, then remove the old key.'));
  // With billing "off" an owner can still pick any plan for free (PATCH /organizations/:id/plan), so taking real money while new businesses start "off" is a free-upgrade hole.
  if (p.provider !== 'none' && cfg.billing.defaultMode !== 'enforce') out.push(item(prod && p.provider === 'razorpay' ? 'fail' : 'warn', 'default-mode-open', `Payments are open but new businesses start in "${cfg.billing.defaultMode}" mode: owners could still pick a paid plan for free, and purchases would not be spent against a balance.`));
  if (!cfg.billing.systemAiDailyCap) out.push(item('warn', 'system-cap', 'SYSTEM_AI_DAILY_CAP is not set: background upkeep has no daily limit per business.'));
  out.push(item('ok', 'default-mode', `New businesses start in "${cfg.billing.defaultMode}" mode.`));
  return out;
};

// Prices that are still what the system shipped with and that nobody has confirmed or published in the Admin panel. -> { actions: [CreditAction], plans: [Plan] }
const SHIPPED = { starter: 99900, pro: 299900, agency: 999900 };
const unconfirmedPrices = async () => {
  const published = await require('./pricing/apply').managedPlanSlugs();
  const last = await AdminAuditLog.findOne({ where: { action: 'pricing.prices_confirmed' }, order: [['id', 'DESC']] });
  const confirmed = last?.newValue?.plans || {};
  const plans = (await Plan.findAll({ where: { isActive: true, slug: Object.keys(SHIPPED) } })).filter((p) => p.pricePaise === SHIPPED[p.slug] && !published.has(p.slug) && confirmed[p.slug] !== p.pricePaise);
  return { plans, actions: await CreditAction.findAll({ where: { provisional: true }, order: [['label', 'ASC']] }) };
};

// Data checks (read the database).
const dataFindings = async (cfg = defaultEnv) => {
  const out = [];
  const plans = await Plan.findAll({ where: { isActive: true } });
  const unpriced = plans.filter((x) => x.pricePaise == null && !['trial', 'growth'].includes(x.slug) /* growth is the legacy plan: kept for existing businesses, deliberately not for sale */ && x.monthlyCredits > 0 && x.billingPeriod === 'monthly');
  out.push(unpriced.length ? item('warn', 'plan-prices', `Plans with credits but no price (cannot be bought): ${unpriced.map((x) => x.slug).join(', ')}.`) : item('ok', 'plan-prices', 'Every paid plan has a price.'));
  const { plans: looksSeed, actions: provisional } = await unconfirmedPrices();
  if (looksSeed.length) out.push(item(cfg.payments.provider === 'razorpay' ? 'fail' : 'warn', 'seed-prices', `These plans still have the placeholder prices the system shipped with: ${looksSeed.map((x) => x.slug).join(', ')}. Change or confirm them in the Admin panel.`));
  const packs = await CreditPack.findAll({ where: { isActive: true } });
  out.push(packs.length ? item('ok', 'packs', `${packs.length} credit pack(s) on sale.`) : item('warn', 'packs', 'No credit packs are on sale.'));
  out.push(provisional.length ? item(cfg.payments.provider === 'razorpay' && cfg.nodeEnv === 'production' ? 'fail' : 'warn', 'action-prices', `${provisional.length} action price(s) are still provisional. Change or confirm them in the Admin panel before charging.`) : item('ok', 'action-prices', 'All action prices are confirmed.'));
  const trial = plans.find((x) => x.slug === 'trial');
  out.push(trial ? item('ok', 'trial', 'The Trial plan exists.') : item('fail', 'trial', 'There is no active Trial plan: lapsed plans have nothing to fall back to.'));
  const open = await require('./referencePhotos.service').countOld();
  if (open) out.push(item('warn', 'reference-photos', `${open} picture(s) or carousel(s) still name an uploaded reference photo by its old public address. They are moved when the server starts; if this stays, the photo could not be found or the storage refused.`));
  const links = require('./tableLinks.service');
  const absent = await links.missing();
  if (!absent.length) out.push(item('ok', 'table-links', 'The database refuses records that name a payment, plan, credit grant or administrator that does not exist.'));
  for (const l of absent) out.push(item('warn', `link-${l.table}-${l.column}`, `The database does not yet protect ${l.table}.${l.column}: ${await links.strays(l)} row(s) name something that no longer exists. Look at them, then run: npm run db:links.`));
  out.push(...await schemaFindings());
  return out;
};

// The database must be fully migrated and the uniqueness rules that money safety rests on must really exist (a missing one would let a duplicate through silently).
const REQUIRED_UNIQUE = [
  ['billing_payments', 'provider,provider_order_id'], ['billing_payments', 'provider,provider_payment_id'], ['billing_webhook_events', 'provider,event_id'],
  ['billing_invoices', 'number'], ['billing_invoices', 'payment_id'], ['billing_credit_notes', 'number'], ['billing_credit_notes', 'source_event'],
  ['credit_lots', 'idempotency_key'], ['credit_holds', 'idempotency_key'],
];
const schemaFindings = async () => {
  const out = [];
  try {
    const dir = path.join(__dirname, '..', 'db', 'migrations');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js'));
    const [done] = await sequelize.query('SELECT name FROM SequelizeMeta');
    const have = new Set(done.map((r) => r.name));
    const pending = files.filter((f) => !have.has(f));
    out.push(pending.length ? item('fail', 'migrations', `${pending.length} migration(s) have not been applied (first: ${pending.sort()[0]}). Run the migrations before taking money.`) : item('ok', 'migrations', 'All migrations are applied.'));
    const [idx] = await sequelize.query("SELECT table_name t, index_name i, GROUP_CONCAT(column_name ORDER BY seq_in_index) c FROM information_schema.statistics WHERE table_schema = DATABASE() AND non_unique = 0 GROUP BY table_name, index_name");
    const present = new Set(idx.map((r) => `${r.t}:${r.c}`));
    const missing = REQUIRED_UNIQUE.filter(([t, c]) => !present.has(`${t}:${c}`)).map(([t, c]) => `${t}(${c})`);
    out.push(missing.length ? item('fail', 'unique-indexes', `Required unique index missing: ${missing.join(', ')}. Duplicate payments, invoices or grants could slip through.`) : item('ok', 'unique-indexes', 'All uniqueness rules that protect payments, invoices and credits are in place.'));
  } catch (err) {
    out.push(item('fail', 'schema-check', 'The database structure could not be checked.')); // fail closed
  }
  return out;
};

const summarise = (items) => ({ ok: !items.some((i) => i.level === 'fail'), failures: items.filter((i) => i.level === 'fail').length, warnings: items.filter((i) => i.level === 'warn').length, items });
const preflight = async (cfg = defaultEnv) => summarise([...configFindings(cfg), ...await dataFindings(cfg)]);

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
const switchMode = async (organizationId, mode, { force = false, actor = 'cli' } = {}) => {
  if (mode === 'enforce' && !force) {
    const r = await enforceReadiness(organizationId);
    if (!r.ready) return { changed: false, reasons: r.reasons };
  }
  let skipped = [];
  if (mode === 'enforce' && force) skipped = (await enforceReadiness(organizationId)).reasons;
  await credits.setMode(Number(organizationId), mode);
  // who/what/why is kept in the ledger itself (a zero-amount note), so an override can never be silent
  await credits.recordAdminEvent(Number(organizationId), `mode -> ${mode}${force ? ' (FORCED' + (skipped.length ? ': ' + skipped.join(' ') : '') + ')' : ''}`.slice(0, 250), actor);
  return { changed: true, mode, forced: !!force, overridden: skipped };
};

module.exports = { unconfirmedPrices, configFindings, dataFindings, preflight, enforceReadiness, rolloutStatus, switchMode };
