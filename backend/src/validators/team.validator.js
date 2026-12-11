const Joi = require('joi');

const inviteSchema = Joi.object({
  email: Joi.string().trim().email().max(254).required(),
  role: Joi.string().valid('admin', 'editor', 'viewer').required(),
});
const roleSchema = Joi.object({ role: Joi.string().valid('admin', 'editor', 'viewer').required() });
const tokenSchema = Joi.object({ token: Joi.string().trim().min(10).max(200).required() });

module.exports = { inviteSchema, roleSchema, tokenSchema };
