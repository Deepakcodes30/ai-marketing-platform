const Joi = require('joi');

const postsQuerySchema = Joi.object({ limit: Joi.number().integer().min(1).max(100) });

const importBodySchema = Joi.object({ days: Joi.number().integer().min(7).max(180), maxPerAccount: Joi.number().integer().min(1).max(120), accountId: Joi.number().integer().positive() });

module.exports = { postsQuerySchema, importBodySchema };
