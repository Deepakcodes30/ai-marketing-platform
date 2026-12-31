const Joi = require('joi');
const { ROLES } = require('../services/creativeDirection/referenceManifest');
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
  // one role per uploaded image, in upload order, comma separated: e.g. "product_identity,model_identity,brand_style"
  referenceRoles: Joi.string().allow('', null).custom((value, helpers) => {
    const roles = value.split(',').map((r) => r.trim());
    return roles.every((r) => ROLES.includes(r)) && roles.length <= 3 ? roles : helpers.error('any.invalid');
  }),
  // 'auto' (default), 'per_slide' (a picture per slide) or 'background' (one shared background)
  slideImagery: Joi.string().valid('auto', 'per_slide', 'background'),
  // a previewed storyboard being drawn as shown
  approvedPlan: Joi.string().max(60000),
  storyboardSignature: Joi.string().pattern(/^\d{13}\.[0-9a-f]{64}$/),
  ...requestFields,
});

const regenerateSlideSchema = Joi.object({ instruction: Joi.string().max(300).allow('', null) });

module.exports = { generateCarouselSchema, regenerateSlideSchema };
