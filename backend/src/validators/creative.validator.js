const Joi = require('joi');
const { ROLES } = require('../services/creativeDirection/referenceManifest');
const { OPTIONS } = require('../services/creativeDirection/placement');

const CREATIVE_TYPES = [
  'image',
  'product_creative',
  'social_post',
  'carousel',
  'ad_creative',
  'thumbnail',
  'banner',
];

// Real Imagen-supported aspect ratios, mapped to a sensible default per
// creative type. The user can override per-request if needed.
const CREATIVE_TYPE_ASPECT_DEFAULTS = {
  image: '1:1',
  product_creative: '3:4',
  social_post: '1:1',
  carousel: '1:1',
  ad_creative: '4:3',
  thumbnail: '16:9',
  banner: '16:9',
};

const ASPECT_RATIOS = ['1:1', '3:4', '4:3', '9:16', '16:9'];

const generateCreativeSchema = Joi.object({
  creativeType: Joi.string().valid(...CREATIVE_TYPES).required(),
  prompt: Joi.string().min(5).max(1000).required(),
  aspectRatio: Joi.string().valid(...ASPECT_RATIOS).allow(''),
  productName: Joi.string().max(150).allow('', null),
  pillarName: Joi.string().max(100).allow('', null),
  placement: Joi.string().valid(...OPTIONS).allow('', null),
  // one role per uploaded file, in upload order, comma separated (multipart): e.g. "product_identity,brand_style"
  referenceRoles: Joi.string().allow('', null).custom((value, helpers) => {
    const roles = value.split(',').map((r) => r.trim());
    return roles.every((r) => ROLES.includes(r)) && roles.length <= 3 ? roles : helpers.error('any.invalid');
  }),
  // Optional: generate from a structured creative brief instead of the plain prompt. Arrives as a string in multipart form-data.
  creativeBriefId: Joi.number().integer().positive().allow('', null),
  // Arrives as a string from multipart form-data, not a real boolean.
  includeLogo: Joi.string().valid('true', 'false').default('true'),
  // Opt in to the post pipeline (creative brief -> scene and text zone -> real headline drawn on the picture -> quality check and vision review).
  // `headline` and `subline` are the text to print; without a headline the picture gets the brief and the checks but no text.
  useBriefPipeline: Joi.string().valid('true', 'false'),
  headline: Joi.string().max(120).allow('', null),
  // How many candidate pictures to make (1 to 3). Left out, the Images screen's usual 3 options are made. A post asks for 1: it uses one picture, and the rest would be paid for and never seen.
  candidates: Joi.number().integer().min(1).max(3),
  subline: Joi.string().max(200).allow('', null),
});

const reviseCreativeSchema = Joi.object({
  instruction: Joi.string().min(3).max(500).required(),
});

module.exports = {
  CREATIVE_TYPES,
  CREATIVE_TYPE_ASPECT_DEFAULTS,
  ASPECT_RATIOS,
  generateCreativeSchema,
  reviseCreativeSchema,
};
