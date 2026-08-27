const Joi = require('joi');
const { websitePattern, websiteMessage } = require('./shared.validator');

// Not every extracted field has a matching Brand Profile column — FAQs,
// contact info, customer promises, and marketing copy have no home there
// yet, so they're intentionally excluded here. They still get saved on the
// WebsiteImport record itself for future steps (e.g. the Business Brain).
const APPLICABLE_FIELDS = [
  'products',
  'pricingSummary',
  'aboutSummary',
  'mission',
  'vision',
  'brandMessaging',
  'usps',
  'detectedColors',
  'detectedFonts',
];

const importWebsiteSchema = Joi.object({
  websiteUrl: Joi.string().pattern(websitePattern).required().messages({
    'string.pattern.base': websiteMessage,
  }),
});

const applyFieldsSchema = Joi.object({
  fields: Joi.array().items(Joi.string().valid(...APPLICABLE_FIELDS)).min(1).required(),
});

module.exports = { importWebsiteSchema, applyFieldsSchema, APPLICABLE_FIELDS };
