const Joi = require('joi');

const generatePlanSchema = Joi.object({
  goalDescription: Joi.string().min(5).max(1000).required(),
  // DAILY: the amount is spent per day. LIFETIME: the amount is the total for the whole run. Chosen by the person, never by the AI.
  budgetType: Joi.string().valid('DAILY', 'LIFETIME').required()
    .messages({ 'any.only': 'Choose a budget type: DAILY or LIFETIME.', 'any.required': 'Choose a budget type: DAILY or LIFETIME.' }),
  budgetAmount: Joi.number().positive().precision(2).required(),
  budgetCurrency: Joi.string().length(3).uppercase().required(),
  adAccountId: Joi.number().integer().allow(null, ''),
});

module.exports = { generatePlanSchema };
