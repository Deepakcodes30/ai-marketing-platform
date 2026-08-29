const Joi = require('joi');
const { websitePattern, websiteMessage } = require('./shared.validator');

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
}).min(1);

module.exports = {
  brandProfileSchema,
  VISUAL_STYLE_OPTIONS,
};
