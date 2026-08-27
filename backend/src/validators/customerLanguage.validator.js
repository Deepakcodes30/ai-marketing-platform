const Joi = require('joi');

const SOURCE_TYPES = ['review', 'comment', 'support_conversation', 'survey_response', 'testimonial'];

const createEntrySchema = Joi.object({
  sourceType: Joi.string().valid(...SOURCE_TYPES).required(),
  content: Joi.string().min(5).max(5000).required(),
});

const bulkCreateEntriesSchema = Joi.object({
  sourceType: Joi.string().valid(...SOURCE_TYPES).required(),
  contents: Joi.array().items(Joi.string().min(5).max(5000)).min(1).max(100).required(),
});

module.exports = { createEntrySchema, bulkCreateEntriesSchema, SOURCE_TYPES };
