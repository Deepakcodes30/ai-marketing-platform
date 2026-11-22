const Joi = require('joi');
const { requestFields } = require('../services/contentRequest');

const PLATFORMS = ['instagram', 'facebook', 'linkedin', 'tiktok', 'youtube'];

const createCaptionSchema = Joi.object({
  platform: Joi.string().valid(...PLATFORMS).required(),
  topic: Joi.string().max(200).allow('', null),
  text: Joi.string().min(1).max(3000).required(),
  hashtags: Joi.array().items(Joi.string().max(50)).max(30),
  pillarName: Joi.string().max(100).allow('', null),
  hookId: Joi.number().integer().allow(null),
  // Signed by the server when it generated and quality-checked this text (see utils/qualityToken.util). Without it the text counts as written by the person.
  qualityToken: Joi.string().max(6000).allow('', null),
  // The text exactly as the server generated it, and a call to action the person had appended to it: lets the server see that only the CTA was added.
  generatedText: Joi.string().max(3000).allow('', null),
  appendedCta: Joi.string().max(200).allow('', null),
});

const updateCaptionSchema = Joi.object({
  text: Joi.string().min(1).max(3000).required(),
});

const generateCaptionsSchema = Joi.object({
  topic: Joi.string().min(3).max(200).required(),
  pillarName: Joi.string().max(100).allow('', null),
  hookId: Joi.number().integer().allow(null),
  platforms: Joi.array().items(Joi.string().valid(...PLATFORMS)).min(1).max(5),
  ...requestFields,
});

const bulkCreateCaptionsSchema = Joi.object({
  captions: Joi.array().items(createCaptionSchema).min(1).max(5).required(),
});

module.exports = {
  createCaptionSchema,
  updateCaptionSchema,
  generateCaptionsSchema,
  bulkCreateCaptionsSchema,
  PLATFORMS,
};
