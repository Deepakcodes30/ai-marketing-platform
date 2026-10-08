const Joi = require('joi');
const { PLATFORMS } = require('./caption.validator');

const judgeDraftSchema = Joi.object({
  topic: Joi.string().min(3).max(300).required(),
  hook: Joi.string().max(300).allow('', null),
  cta: Joi.string().max(200).allow('', null),
  captions: Joi.array().items(Joi.object({
    platform: Joi.string().valid(...PLATFORMS).required(),
    text: Joi.string().min(1).max(3000).required(),
    hashtags: Joi.array().items(Joi.string().max(60)).max(30),
  })).min(1).max(5).required(),
});

const listEvaluationsQuerySchema = Joi.object({
  subjectType: Joi.string().valid('batch_item', 'carousel', 'creative', 'manual'),
  subjectId: Joi.number().integer().positive(),
  kind: Joi.string().valid('content', 'creative'),
  verdict: Joi.string().valid('reject', 'improve', 'acceptable', 'strong'),
  limit: Joi.number().integer().min(1).max(200),
});

module.exports = { judgeDraftSchema, listEvaluationsQuerySchema };
