const Joi = require('joi');

const SPECIAL_AD_CATEGORIES = ['NONE', 'HOUSING', 'EMPLOYMENT', 'FINANCIAL_PRODUCTS_SERVICES', 'SOCIAL_ISSUES_ELECTIONS_POLITICS'];

const generateDraftSchema = Joi.object({
  adAccountId: Joi.number().integer().required(),
  campaignPlanId: Joi.number().integer().allow(null, ''),
  goalDescription: Joi.string().min(5).max(1000).required(),
  budgetAmount: Joi.number().positive().required(),
  // A legal/compliance declaration, not a creative choice - Meta requires
  // every campaign to declare this, and under-declaring (e.g. a housing
  // or credit ad marked NONE) is a real policy violation risk. Requiring
  // an explicit answer here means this never gets left to the AI to
  // guess at.
  specialAdCategory: Joi.string()
    .valid(...SPECIAL_AD_CATEGORIES)
    .required()
    .messages({ 'any.only': `specialAdCategory must be one of: ${SPECIAL_AD_CATEGORIES.join(', ')}` }),
  // Meta requires an ad set with a daily_budget and an end_time to run
  // for more than 24 hours - requiring at least 2 days out here gives a
  // real buffer for the time between generating and actually approving
  // a draft, rather than a campaign silently running forever with no
  // stop date at all (the actual gap this closes). A custom validator
  // (not .min() with a precomputed Date) is used deliberately - .min()
  // with a static value would freeze "now" at the moment this module
  // first loads, silently going stale for the entire lifetime of the
  // running server.
  endDate: Joi.date()
    .iso()
    .required()
    .custom((value, helpers) => {
      const minDate = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
      if (value < minDate) return helpers.error('date.min');
      return value;
    })
    .messages({ 'date.min': 'The end date must be at least 2 days from now.' }),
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

module.exports = { generateDraftSchema, updateAdSetSchema, updateAdCreativeSchema, SPECIAL_AD_CATEGORIES };
