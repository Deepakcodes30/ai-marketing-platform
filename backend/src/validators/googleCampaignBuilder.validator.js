const Joi = require('joi');

const generateDraftSchema = Joi.object({
  adAccountId: Joi.number().integer().required(),
  campaignPlanId: Joi.number().integer().allow(null, ''),
  goalDescription: Joi.string().min(5).max(1000).required(),
  budgetAmount: Joi.number().positive().required(),
  finalUrl: Joi.string().uri().allow(null, ''),
});

module.exports = { generateDraftSchema };
