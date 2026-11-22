const Joi = require('joi');
const { requestFields } = require('../services/contentRequest');

const HOOK_TYPES = [
  'curiosity',
  'pain',
  'desire',
  'contrarian',
  'story',
  'problem',
  'benefit',
  'social_proof',
  'fear',
  'education',
];

const createHookSchema = Joi.object({
  topic: Joi.string().max(200).allow('', null),
  hookType: Joi.string().valid(...HOOK_TYPES).required(),
  text: Joi.string().min(1).max(500).required(),
  pillarName: Joi.string().max(100).allow('', null),
});

const updateHookSchema = Joi.object({
  text: Joi.string().min(1).max(500).required(),
});

const generateHooksSchema = Joi.object({
  topic: Joi.string().min(3).max(200).required(),
  pillarName: Joi.string().max(100).allow('', null),
  ...requestFields,
});

const bulkCreateHooksSchema = Joi.object({
  hooks: Joi.array().items(createHookSchema).min(1).max(10).required(),
});

module.exports = { createHookSchema, updateHookSchema, generateHooksSchema, bulkCreateHooksSchema, HOOK_TYPES };
