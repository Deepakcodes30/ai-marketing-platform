const Joi = require('joi');

const STATUSES = ['planned', 'published', 'skipped'];
const APPROVAL_STATUSES = ['pending', 'approved', 'rejected'];

const entryFields = {
  scheduledDate: Joi.date().iso(),
  pillarName: Joi.string().max(100).allow('', null),
  platform: Joi.string().max(50),
  platforms: Joi.array().items(Joi.string().max(50)).min(1).max(10),
  format: Joi.string().max(50),
  topic: Joi.string().max(200).allow('', null),
  objective: Joi.string().max(200).allow('', null),
  hook: Joi.string().max(500).allow('', null),
  cta: Joi.string().max(100).allow('', null),
  contentConcept: Joi.string().max(2000).allow('', null),
  hashtags: Joi.array().items(Joi.string().max(50)).max(20),
  bestTime: Joi.string().max(50).allow('', null),
  status: Joi.string().valid(...STATUSES),
  approvalStatus: Joi.string().valid(...APPROVAL_STATUSES),
};

const createEntrySchema = Joi.object({
  ...entryFields,
  scheduledDate: Joi.date().iso().required(),
  format: Joi.string().max(50).required(),
})
  .xor('platform', 'platforms') // exactly one of these must be provided, not both, not neither
  .messages({ 'object.xor': 'Provide either a single platform or a list of platforms, not both.' });

const updateEntrySchema = Joi.object(entryFields).min(1);

const generateCalendarSchema = Joi.object({
  startDate: Joi.date().iso().required(),
  days: Joi.number().integer().min(1).max(30).default(14),
});

const bulkCreateEntriesSchema = Joi.object({
  entries: Joi.array().items(createEntrySchema).min(1).max(30).required(),
});

const duplicateEntrySchema = Joi.object({
  scheduledDate: Joi.date().iso(),
});

module.exports = {
  createEntrySchema,
  updateEntrySchema,
  generateCalendarSchema,
  bulkCreateEntriesSchema,
  duplicateEntrySchema,
};
