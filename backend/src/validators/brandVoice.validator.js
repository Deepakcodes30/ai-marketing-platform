const Joi = require('joi');
const { TONES, MAX_TONES } = require('../services/brandVoiceTones');

const upsertBrandVoiceSchema = Joi.object({
  wordsToUse: Joi.array().items(Joi.string().max(100)).max(30),
  wordsToAvoid: Joi.array().items(Joi.string().max(100)).max(30),
  sentenceStyle: Joi.string().max(1000).allow('', null),
  emotionalTone: Joi.string().max(1000).allow('', null),
  formattingRules: Joi.array().items(Joi.string().max(300)).max(20),
  alwaysRules: Joi.array().items(Joi.string().max(200)).max(15),
  neverRules: Joi.array().items(Joi.string().max(200)).max(15),
  tones: Joi.array().items(Joi.string().valid(...TONES)).max(MAX_TONES),
  voiceSamples: Joi.string().max(6000).allow('', null),
  status: Joi.string().valid('draft', 'approved'),
}).min(1);

// "Learn my style from these": the posts the person likes. Optional; with none, the voice is written from the business information alone.
const generateBrandVoiceSchema = Joi.object({
  voiceSamples: Joi.string().max(6000).allow('', null),
});

module.exports = { upsertBrandVoiceSchema, generateBrandVoiceSchema };
