const Joi = require('joi');
const { requestFields } = require('../services/contentRequest');
const { ARCHETYPE_KEYS } = require('../services/carousel/archetypes');

const generateCarouselSchema = Joi.object({
  topic: Joi.string().min(5).max(300).required(),
  pillarName: Joi.string().max(100).allow('', null),
  productName: Joi.string().max(150).allow('', null),
  // The product photo now runs through the whole carousel. Defaults to on whenever a product with photos is named.
  useProductPhoto: Joi.boolean(),
  // Old name for the same switch, still accepted so existing callers keep working.
  useProductPhotoForCover: Joi.boolean(),
  // Optional: build the story from a content opportunity (its pain point, insight and angle).
  opportunityId: Joi.number().integer().positive().allow(null),
  // Optional: force an archetype. Without it, the opportunity's archetype is used, or the planner chooses one.
  archetype: Joi.string().valid(...ARCHETYPE_KEYS).allow('', null),
  // Optional: the generated background picture that runs across the slides. Defaults to what the archetype calls for.
  useGeneratedBackdrop: Joi.boolean(),
  ...requestFields,
});

module.exports = { generateCarouselSchema };
