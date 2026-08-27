const Joi = require('joi');
const { websitePattern, websiteMessage } = require('./shared.validator');

// Single source of truth, mirrored via GET /api/v1/brand-profile/options
// so the frontend never hardcodes its own copy (same pattern as
// organization.validator.js's industry/country/currency lists).
const TONE_OF_VOICE_OPTIONS = [
  'Professional', 'Playful', 'Bold', 'Friendly', 'Luxurious', 'Minimalist',
  'Authoritative', 'Quirky', 'Warm', 'Innovative', 'Trustworthy', 'Energetic',
];

const VISUAL_STYLE_OPTIONS = [
  'Minimalist', 'Bold & vibrant', 'Elegant & luxurious', 'Playful & fun',
  'Modern & tech', 'Rustic & organic', 'Vintage & retro', 'Corporate & professional', 'Other',
];

const hexColor = Joi.string().pattern(/^#([0-9A-Fa-f]{6}|[0-9A-Fa-f]{3})$/);

const brandProfileSchema = Joi.object({
  name: Joi.string().min(2).max(150).allow('', null),
  website: Joi.string().pattern(websitePattern).allow('', null).messages({
    'string.pattern.base': websiteMessage,
  }),
  description: Joi.string().max(2000).allow('', null),
  mission: Joi.string().max(1000).allow('', null),
  vision: Joi.string().max(1000).allow('', null),
  values: Joi.array().items(Joi.string().max(50)).max(10),
  toneOfVoice: Joi.array().items(Joi.string().valid(...TONE_OF_VOICE_OPTIONS)).max(6),
  toneNotes: Joi.string().max(500).allow('', null),
  targetCustomer: Joi.string().max(1000).allow('', null),
  positioning: Joi.string().max(1000).allow('', null),
  usp: Joi.string().max(1000).allow('', null),
  products: Joi.string().max(2000).allow('', null),
  pricing: Joi.string().max(1000).allow('', null),
  competitors: Joi.string().max(1000).allow('', null),
  brandColors: Joi.array().items(hexColor).max(6),
  headingFont: Joi.string().max(100).allow('', null),
  bodyFont: Joi.string().max(100).allow('', null),
  visualStyle: Joi.string().valid(...VISUAL_STYLE_OPTIONS).allow('', null),
  alwaysRules: Joi.array().items(Joi.string().max(200)).max(15),
  neverRules: Joi.array().items(Joi.string().max(200)).max(15),
}).min(1);

module.exports = {
  brandProfileSchema,
  TONE_OF_VOICE_OPTIONS,
  VISUAL_STYLE_OPTIONS,
};
