const Joi = require('joi');
const { CHARGE_UNIT } = require('../services/pricing/chargeUnit');

const password = Joi.string().max(200).required();
const reason = Joi.string().trim().min(3).max(500).required();
const role = Joi.string().pattern(/^[a-z][a-z0-9_]{1,29}$/).messages({ 'string.pattern.base': 'Choose one of the roles.' }); // which ones exist: roles.service
const token = Joi.string().hex().length(64).required();
const code = Joi.string().max(12);

// A whole plan as it should be after the change (not a patch), so nothing is changed by leaving it out.
const whole = (max) => Joi.number().integer().min(0).max(max);
const planValues = Joi.object({
  onSale: Joi.boolean().required(),
  pricePaise: Joi.number().integer().min(100).max(100000000).allow(null).required(),
  monthlyCredits: Joi.number().integer().min(1).max(10000000).required(),
  trialDays: Joi.number().integer().min(1).max(365).allow(null).required(),
  terms: Joi.array().min(1).max(4).items(Joi.object({ months: Joi.number().valid(1, 3, 6, 12).required(), discountPercent: whole(90).required() })).required(),
  limits: Joi.object({ seats: whole(100000).allow(null).required(), adAccounts: whole(100000).allow(null).required(), workspaces: whole(100000).allow(null).required(), productImport: whole(100000).allow(null).required() }).required(),
  features: Joi.array().max(500).unique().items(Joi.string().max(255)).required(),
}).required();
const effectiveAt = Joi.date().iso().allow(null);

// Credit Management
const count = (min, max) => Joi.number().integer().min(min).max(max).required();
// Any other unit is refused, not ignored: it would look published and be charged per request.
const unit = Joi.string().valid(CHARGE_UNIT).messages({ 'any.only': 'Costs can only be charged per request. Charging per picture is not available yet.' });
const actionValues = Joi.object({ charged: Joi.boolean().required(), credits: count(1, 100000), unit }).required();
const packValues = Joi.object({ onSale: Joi.boolean().required(), credits: count(1, 10000000), pricePaise: count(100, 100000000) }).required();
const ruleValues = Joi.object({ topupValidDays: count(30, 3650), refundValidDays: count(1, 365), slideRegenerations: count(0, 10) }).required();
const version = Joi.number().integer().positive().allow(null).required();
const previewOf = (values) => Joi.object({ values, effectiveAt });
const publishOf = (values) => Joi.object({ values, effectiveAt, expectedVersionId: version, reason, password });

// AI Provider & Cost
const day = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/);
const price = Joi.number().min(0).max(1000000).allow(null);
const currency = Joi.string().valid('USD', 'INR').required();
const providerName = Joi.string().pattern(/^[a-z0-9_-]{1,30}$/).required();
const recalc = { from: day.required(), scope: Joi.string().valid('unknown', 'all').required() };

// Users & Businesses, Transactions
const text = Joi.string().trim().max(100).allow('');
const before = Joi.number().integer().positive();
const accountState = Joi.string().valid('active', 'suspended');
const statusChange = Joi.object({ withBusinesses: Joi.boolean().default(false), reason, password });

module.exports = {
  confirmPricesSchema: Joi.object({
    actions: Joi.object().pattern(/^[a-z0-9_]{1,60}$/, Joi.number().integer().positive()).max(500).required(), plans: Joi.object().pattern(/^[a-z0-9_-]{1,60}$/, Joi.number().integer().positive()).max(50).required(), reason, password,
  }),
  customerListSchema: Joi.object({ search: text, status: accountState, before }),
  statusChangeSchema: statusChange,
  freeAccessSchema: Joi.object({ planId: Joi.number().integer().positive().required(), until: Joi.date().iso().allow(null).required(), reason, password }),
  paymentListSchema: Joi.object({ search: text, status: Joi.string().valid('created', 'paid', 'failed', 'refunded'), before }),
  creditListSchema: Joi.object({ search: text, type: Joi.string().valid('grant', 'spend', 'refund', 'expire', 'adjust'), before }),
  monthQuerySchema: Joi.object({ month: Joi.string().pattern(/^20\d{2}-(0[1-9]|1[0-2])$/) }),
  rateSchema: Joi.object({
    provider: providerName, model: Joi.string().pattern(/^[A-Za-z0-9._:\/-]{1,80}$/).required(), currency,
    prices: Joi.object({ inputPerMTok: price, outputPerMTok: price, cachedInputPerMTok: price, perImage: price, perVideo: price, perMillionCharacters: price }).required(),
    effectiveFrom: day.required(), source: Joi.string().trim().min(3).max(300).required(), reason, password,
  }),
  fxSchema: Joi.object({ rate: Joi.number().greater(0).max(100000).precision(6).required(), effectiveFrom: day.required(), source: Joi.string().trim().min(3).max(300).required(), reason, password }),
  costVersionSchema: Joi.object({ kind: Joi.string().valid('rate', 'fx').required(), id: Joi.number().integer().positive().required() }),
  recalculatePreviewSchema: Joi.object(recalc),
  recalculateSchema: Joi.object({ ...recalc, priceSet: Joi.string().hex().length(32).required().messages({ 'any.required': 'Check the costs first, then save them. If this page has been open for a while, reload it.' }), reason, password }),
  invoiceSchema: Joi.object({
    provider: providerName, periodStart: day.required(), periodEnd: day.required(), amount: Joi.number().min(0).max(1000000000).required(), currency,
    reference: Joi.string().trim().min(1).max(120).required(), reason, password,
  }),
  actionPreviewSchema: previewOf(actionValues),
  actionPublishSchema: publishOf(actionValues),
  packPreviewSchema: previewOf(packValues),
  packPublishSchema: publishOf(packValues),
  rulesPreviewSchema: previewOf(ruleValues),
  rulesPublishSchema: publishOf(ruleValues),
  newPackSchema: Joi.object({ values: packValues, reason, password }),
  actionKeySchema: Joi.object({ key: Joi.string().pattern(/^[a-z0-9_]{1,60}$/).required() }),
  creditVersionSchema: Joi.object({ kind: Joi.string().valid('action', 'pack', 'policy').required(), id: Joi.number().integer().positive().required() }),
  adjustSchema: Joi.object({
    direction: Joi.string().valid('add', 'remove').required(), amount: count(1, 1000000), expiresInDays: Joi.number().integer().min(1).max(3650).allow(null),
    requestKey: Joi.string().pattern(/^[A-Za-z0-9-]{8,80}$/).required(), reason, password,
  }),
  passwordSchema: Joi.object({ password }),
  signInSchema: Joi.object({ password, code: code.allow(''), recoveryCode: Joi.string().max(20).allow('') }),
  enableMfaSchema: Joi.object({ password, code: code.required() }),
  tokenSchema: Joi.object({ token }),
  inviteSchema: Joi.object({ email: Joi.string().trim().email({ tlds: false }).max(254).required(), role: role.required(), reason, password }),
  confirmSchema: Joi.object({ reason, password }),
  updateMemberSchema: Joi.object({ role, status: Joi.string().valid('active', 'suspended', 'removed'), reason, password }).or('role', 'status'),
  idSchema: Joi.object({ id: Joi.number().integer().positive().required() }),
  planPreviewSchema: Joi.object({ values: planValues, effectiveAt }),
  planPublishSchema: Joi.object({ values: planValues, effectiveAt, expectedVersionId: Joi.number().integer().positive().allow(null).required(), reason, password }),
  auditQuerySchema: Joi.object({ before: Joi.number().integer().positive(), action: Joi.string().max(80), area: Joi.string().valid('admin', 'pricing', 'credits', 'costs', 'customers'), organizationId: Joi.number().integer().positive(), limit: Joi.number().integer().min(1).max(100).default(50) }),
};
