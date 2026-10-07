const Joi = require('joi');

// Every intelligence endpoint works on one connected Google Ads account.
const accountQuerySchema = Joi.object({ adAccountId: Joi.number().integer().positive().required() });
const termsQuerySchema = Joi.object({
  adAccountId: Joi.number().integer().positive().required(),
  class: Joi.string().valid('WINNER', 'PROMISING', 'WASTE', 'NEUTRAL'),
  limit: Joi.number().integer().min(1).max(500),
});
const proposalsQuerySchema = Joi.object({
  adAccountId: Joi.number().integer().positive(),
  status: Joi.string().valid('proposed', 'applied', 'dismissed', 'failed', 'stale'),
  type: Joi.string().valid('ADD_KEYWORD', 'ADD_NEGATIVE', 'AD_COPY', 'LANDING_PAGE'),
});
const accountBodySchema = Joi.object({ adAccountId: Joi.number().integer().positive().required() });

module.exports = { accountQuerySchema, termsQuerySchema, proposalsQuerySchema, accountBodySchema };
