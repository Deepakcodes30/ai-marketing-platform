const Joi = require('joi');
const { ROLES } = require('../config/adminRoles');

const password = Joi.string().max(200).required();
const reason = Joi.string().trim().min(3).max(500).required();
const role = Joi.string().valid(...Object.keys(ROLES));
const token = Joi.string().hex().length(64).required();
const code = Joi.string().max(12);

module.exports = {
  passwordSchema: Joi.object({ password }),
  signInSchema: Joi.object({ password, code: code.allow(''), recoveryCode: Joi.string().max(20).allow('') }),
  enableMfaSchema: Joi.object({ password, code: code.required() }),
  tokenSchema: Joi.object({ token }),
  inviteSchema: Joi.object({ email: Joi.string().trim().email({ tlds: false }).max(254).required(), role: role.required(), reason, password }),
  confirmSchema: Joi.object({ reason, password }),
  updateMemberSchema: Joi.object({ role, status: Joi.string().valid('active', 'suspended', 'removed'), reason, password }).or('role', 'status'),
  idSchema: Joi.object({ id: Joi.number().integer().positive().required() }),
  auditQuerySchema: Joi.object({ before: Joi.number().integer().positive(), action: Joi.string().max(80), limit: Joi.number().integer().min(1).max(100).default(50) }),
};
