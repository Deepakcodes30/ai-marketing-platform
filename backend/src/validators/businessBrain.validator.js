const Joi = require('joi');

const versionParamsSchema = Joi.object({
  organizationId: Joi.number().integer().positive().required(),
  version: Joi.number().integer().positive().required(),
});

const compareQuerySchema = Joi.object({
  from: Joi.number().integer().positive().required(),
  to: Joi.number().integer().positive().required(),
});

module.exports = { versionParamsSchema, compareQuerySchema };
