const Joi = require('joi');

const createExperimentSchema = Joi.object({
  platform: Joi.string().valid('meta', 'google'),
  name: Joi.string().trim().min(1).max(160).required(),
  hypothesis: Joi.string().trim().min(1).max(2000).required(),
  dimension: Joi.string().trim().min(1).max(48).required(),
  metric: Joi.string().valid('ctr', 'cvr', 'cpa').required(),
  variants: Joi.array().items(Joi.object({ label: Joi.string().trim().max(120).allow(''), value: Joi.string().trim().min(1).max(120).required(), adId: Joi.number().integer().positive().required() })).min(2).max(5).required(),
  minDays: Joi.number().integer().min(1).max(120),
  maxDays: Joi.number().integer().min(1).max(120),
  minImpressions: Joi.number().integer().min(1),
  minEvents: Joi.number().integer().min(1),
});
const listQuerySchema = Joi.object({ status: Joi.string().valid('draft', 'running', 'concluded', 'stopped') });

module.exports = { createExperimentSchema, listQuerySchema };
