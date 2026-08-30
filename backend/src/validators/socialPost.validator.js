const Joi = require('joi');

const createSocialPostSchema = Joi.object({
  socialAccountId: Joi.number().integer().required(),
  calendarEntryId: Joi.number().integer().allow(null),
  caption: Joi.string().max(3000).allow('', null),
  mediaUrl: Joi.string().uri().allow('', null),
  scheduledAt: Joi.date().iso().allow(null),
});

const updateSocialPostSchema = Joi.object({
  caption: Joi.string().max(3000).allow('', null),
  mediaUrl: Joi.string().uri().allow('', null),
  scheduledAt: Joi.date().iso().allow(null),
}).min(1);

const scheduleSchema = Joi.object({
  scheduledAt: Joi.date().iso().required(),
});

module.exports = { createSocialPostSchema, updateSocialPostSchema, scheduleSchema };
