const Joi = require('joi');

const createSocialPostSchema = Joi.object({
  socialAccountId: Joi.number().integer().required(),
  calendarEntryId: Joi.number().integer().allow(null, ''),
  caption: Joi.string().max(3000).allow('', null),
  scheduledAt: Joi.date().iso().allow(null, ''),
  sourceType: Joi.string().valid('creative', 'carousel', 'video').allow('', null),
  sourceId: Joi.number().integer().allow('', null),
});

const fromCaptionSchema = Joi.object({
  socialAccountId: Joi.number().integer().required(),
  scheduledAt: Joi.date().iso().allow(null, ''),
  sourceType: Joi.string().valid('creative', 'carousel', 'video').allow('', null),
  sourceId: Joi.number().integer().allow('', null),
});

const publishSourceSchema = Joi.object({
  sourceType: Joi.string().valid('creative', 'carousel', 'video').required(),
  sourceId: Joi.number().integer().required(),
  accountIds: Joi.array().items(Joi.number().integer()).min(1).max(10).required(),
  caption: Joi.string().max(3000).allow('', null),
  scheduledAt: Joi.date().iso().allow(null, ''),
});

const updateSocialPostSchema = Joi.object({
  caption: Joi.string().max(3000).allow('', null),
  scheduledAt: Joi.date().iso().allow(null, ''),
});

const scheduleSchema = Joi.object({
  scheduledAt: Joi.date().iso().required(),
});

const resolvePublishSchema = Joi.object({ outcome: Joi.string().valid('published', 'not_published').required() });

module.exports = { publishSourceSchema, resolvePublishSchema, createSocialPostSchema, fromCaptionSchema, updateSocialPostSchema, scheduleSchema };
