const Joi = require('joi');
const { websitePattern, websiteMessage } = require('./shared.validator');

const createCompetitorSchema = Joi.object({
  name: Joi.string().min(1).max(200).required(),
  website: Joi.string().pattern(websitePattern).allow('', null).messages({
    'string.pattern.base': websiteMessage,
  }),
});

const suggestedCompetitorSchema = Joi.object({
  name: Joi.string().min(1).max(200).required(),
  website: Joi.string().allow('', null),
  reason: Joi.string().allow('', null),
});

const bulkCreateCompetitorsSchema = Joi.object({
  competitors: Joi.array().items(suggestedCompetitorSchema).min(1).max(10).required(),
});

module.exports = { createCompetitorSchema, bulkCreateCompetitorsSchema };
