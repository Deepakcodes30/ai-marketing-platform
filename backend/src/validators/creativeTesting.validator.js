const Joi = require('joi');

const creativeSelectionSchema = Joi.object({
  sourceType: Joi.string().valid('creative', 'carousel', 'video').required(),
  sourceId: Joi.number().integer().required(),
});

const generateMatrixSchema = Joi.object({
  adSetId: Joi.number().integer().required(),
  topic: Joi.string().min(3).max(200).required(),
  productName: Joi.string().max(150).allow('', null),
  pillarName: Joi.string().max(100).allow('', null),
  hookTypes: Joi.array().items(Joi.string()).min(1).max(5).required(),
  creativeSelections: Joi.array().items(creativeSelectionSchema).min(1).max(5).required(),
  ctaTypes: Joi.array().items(Joi.string()).min(1).max(3).required(),
});

const variationSchema = Joi.object({
  testBatchId: Joi.string().required(),
  name: Joi.string().required(),
  headline: Joi.string().allow('', null),
  primaryText: Joi.string().allow('', null),
  description: Joi.string().allow('', null),
  ctaType: Joi.string().required(),
  creativeSourceType: Joi.string().valid('creative', 'carousel', 'video').required(),
  creativeSourceId: Joi.number().integer().required(),
  hookType: Joi.string().allow('', null),
});

const addSelectedSchema = Joi.object({
  adSetId: Joi.number().integer().required(),
  variations: Joi.array().items(variationSchema).min(1).max(40).required(),
});

module.exports = { generateMatrixSchema, addSelectedSchema };
