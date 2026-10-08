const Joi = require('joi');
const { CREATIVE_TYPES, ASPECT_RATIOS } = require('./creative.validator');

const generateBriefSchema = Joi.object({
  opportunityId: Joi.number().integer().positive().required(),
  creativeType: Joi.string().valid(...CREATIVE_TYPES).required(),
  aspectRatio: Joi.string().valid(...ASPECT_RATIOS).allow('', null),
  productName: Joi.string().max(150).allow('', null),
});

const listBriefsQuerySchema = Joi.object({
  opportunityId: Joi.number().integer().positive(),
});

module.exports = { generateBriefSchema, listBriefsQuerySchema };
