const Joi = require('joi');
const { ROLES } = require('../config/adminRoles');

const password = Joi.string().max(200).required();
const reason = Joi.string().trim().min(3).max(500).required();
const role = Joi.string().valid(...Object.keys(ROLES));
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
const actionValues = Joi.object({ charged: Joi.boolean().required(), credits: count(1, 100000) }).required();
const packValues = Joi.object({ onSale: Joi.boolean().required(), credits: count(1, 10000000), pricePaise: count(100, 100000000) }).required();
const ruleValues = Joi.object({ topupValidDays: count(30, 3650), refundValidDays: count(1, 365), slideRegenerations: count(0, 10) }).required();
const version = Joi.number().integer().positive().allow(null).required();
const previewOf = (values) => Joi.object({ values, effectiveAt });
const publishOf = (values) => Joi.object({ values, effectiveAt, expectedVersionId: version, reason, password });

module.exports = {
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
  auditQuerySchema: Joi.object({ before: Joi.number().integer().positive(), action: Joi.string().max(80), limit: Joi.number().integer().min(1).max(100).default(50) }),
};
