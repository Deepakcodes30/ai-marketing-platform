const Joi = require('joi');

const generateDraftSchema = Joi.object({
  adAccountId: Joi.number().integer().required(),
  campaignPlanId: Joi.number().integer().allow(null, ''),
  goalDescription: Joi.string().min(5).max(1000).required(),
  budgetAmount: Joi.number().positive().required(),
  generateFreshCreatives: Joi.boolean(),
  productName: Joi.string().allow(null, ''),
});

const updateAdSetSchema = Joi.object({
  dailyBudget: Joi.number().positive(),
  targeting: Joi.object(),
}).min(1);

const updateAdCreativeSchema = Joi.object({
  creativeSourceType: Joi.string().valid('creative', 'carousel', 'video').required(),
  creativeSourceId: Joi.number().integer().required(),
});

module.exports = { generateDraftSchema, updateAdSetSchema, updateAdCreativeSchema };
