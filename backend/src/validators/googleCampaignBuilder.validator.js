const Joi = require('joi');

const generateDraftSchema = Joi.object({
  adAccountId: Joi.number().integer().required(),
  campaignPlanId: Joi.number().integer().allow(null, ''),
  goalDescription: Joi.string().min(5).max(1000).required(),
  budgetAmount: Joi.number().positive().required(),
  finalUrl: Joi.string().uri().allow(null, ''),
  // A real, enforced stop date - without this, a campaign runs
  // indefinitely once approved and unpaused, exactly the same gap
  // already closed for Meta. At least 2 days out gives real buffer for
  // the time between generating and actually approving a draft.
  endDate: Joi.date()
    .iso()
    .required()
    .custom((value, helpers) => {
      const minDate = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
      if (value < minDate) return helpers.error('date.min');
      return value;
    })
    .messages({ 'date.min': 'The end date must be at least 2 days from now.' }),
  // ISO 639-1-style code (e.g. "en", "hi", "es") - resolved to a real
  // Google language constant at approval time. Defaults to English,
  // but this is a genuine, meaningful choice for multi-lingual markets,
  // not a silent, unconfigurable default.
  language: Joi.string().lowercase().min(2).max(5).default('en'),
});

module.exports = { generateDraftSchema };
