const Joi = require('joi');

const generatePlanSchema = Joi.object({
  goalDescription: Joi.string().min(5).max(1000).required(),
  budgetAmount: Joi.number().positive().required(),
  budgetCurrency: Joi.string().length(3).uppercase().required(),
  adAccountId: Joi.number().integer().allow(null, ''),
});

module.exports = { generatePlanSchema };
