const Joi = require('joi');

const createAdCopySchema = Joi.object({
  topic: Joi.string().max(200).allow('', null),
  productName: Joi.string().max(150).allow('', null),
  primaryText: Joi.string().min(1).max(1000).required(),
  headline: Joi.string().min(1).max(150).required(),
  description: Joi.string().max(150).allow('', null),
  cta: Joi.string().max(50).allow('', null),
  hookId: Joi.number().integer().allow(null),
});

const updateAdCopySchema = Joi.object({
  primaryText: Joi.string().min(1).max(1000),
  headline: Joi.string().min(1).max(150),
  description: Joi.string().max(150).allow('', null),
  cta: Joi.string().max(50).allow('', null),
}).min(1);

const generateAdCopySchema = Joi.object({
  topic: Joi.string().min(3).max(200).required(),
  productName: Joi.string().max(150).allow('', null),
  hookId: Joi.number().integer().allow(null),
  count: Joi.number().integer().min(1).max(5).default(3),
});

const bulkCreateAdCopySchema = Joi.object({
  adCopies: Joi.array().items(createAdCopySchema).min(1).max(5).required(),
});

const HOOK_TYPES = ['curiosity', 'pain', 'desire', 'contrarian', 'story', 'problem', 'benefit', 'social_proof', 'fear', 'education'];

const generateVariantSetSchema = Joi.object({
  topic: Joi.string().min(3).max(200).required(),
  productName: Joi.string().max(150).allow('', null),
  pillarName: Joi.string().max(100).allow('', null),
  hookTypes: Joi.array().items(Joi.string().valid(...HOOK_TYPES)).min(2).max(10).required(),
});

module.exports = {
  HOOK_TYPES,
  createAdCopySchema,
  updateAdCopySchema,
  generateAdCopySchema,
  bulkCreateAdCopySchema,
  generateVariantSetSchema,
};
