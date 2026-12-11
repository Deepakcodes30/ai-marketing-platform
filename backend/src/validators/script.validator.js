const Joi = require('joi');
const { requestFields } = require('../services/contentRequest');

const SCRIPT_TYPES = [
  'reels',
  'tiktok',
  'shorts',
  'ugc',
  'founder_video',
  'product_demo',
  'educational',
  'testimonial',
];

const sceneSchema = Joi.object({
  visual: Joi.string().max(500).allow('', null),
  voiceover: Joi.string().max(500).allow('', null),
  duration: Joi.string().max(50).allow('', null),
});

const createScriptSchema = Joi.object({
  scriptType: Joi.string().valid(...SCRIPT_TYPES).required(),
  topic: Joi.string().max(200).allow('', null),
  hook: Joi.string().max(500).allow('', null),
  hookId: Joi.number().integer().allow(null),
  scenes: Joi.array().items(sceneSchema).max(20),
  cta: Joi.string().max(200).allow('', null),
  estimatedLength: Joi.string().max(50).allow('', null),
  pillarName: Joi.string().max(100).allow('', null),
  opportunityId: Joi.number().integer().positive().allow(null),
  // The script preview the person saved came from the AI ('ai_generated'); without this the field was silently dropped and every saved script was recorded as 'manual'.
  source: Joi.string().valid('manual', 'ai_generated'),
});

const updateScriptSchema = Joi.object({
  topic: Joi.string().max(200).allow('', null),
  hook: Joi.string().max(500).allow('', null),
  scenes: Joi.array().items(sceneSchema).max(20),
  cta: Joi.string().max(200).allow('', null),
  estimatedLength: Joi.string().max(50).allow('', null),
}).min(1);

const generateScriptSchema = Joi.object({
  scriptType: Joi.string().valid(...SCRIPT_TYPES).required(),
  topic: Joi.string().min(3).max(200).required(),
  pillarName: Joi.string().max(100).allow('', null),
  hookId: Joi.number().integer().allow(null),
  ...requestFields,
});

module.exports = { createScriptSchema, updateScriptSchema, generateScriptSchema, SCRIPT_TYPES };
