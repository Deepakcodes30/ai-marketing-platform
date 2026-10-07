const Joi = require('joi');

const askQuestionSchema = Joi.object({
  question: Joi.string().min(3).max(500).required(),
});

const versionParamsSchema = Joi.object({
  organizationId: Joi.number().integer().positive().required(),
  version: Joi.number().integer().positive().required(),
});

const compareQuerySchema = Joi.object({
  from: Joi.number().integer().positive().required(),
  to: Joi.number().integer().positive().required(),
});

module.exports = { askQuestionSchema, versionParamsSchema, compareQuerySchema };
