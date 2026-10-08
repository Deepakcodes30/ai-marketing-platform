const Joi = require('joi');

const postsQuerySchema = Joi.object({ limit: Joi.number().integer().min(1).max(100) });

module.exports = { postsQuerySchema };
