const Joi = require('joi');

const upsertBrandVoiceSchema = Joi.object({
  wordsToUse: Joi.array().items(Joi.string().max(100)).max(30),
  wordsToAvoid: Joi.array().items(Joi.string().max(100)).max(30),
  sentenceStyle: Joi.string().max(1000).allow('', null),
  emotionalTone: Joi.string().max(1000).allow('', null),
  formattingRules: Joi.array().items(Joi.string().max(300)).max(20),
}).min(1);

module.exports = { upsertBrandVoiceSchema };
