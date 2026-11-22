const Joi = require('joi');
const { FORMATS, STATUSES, MAX_COUNT } = require('../services/contentOpportunity.service');

const generateOpportunitiesSchema = Joi.object({
  count: Joi.number().integer().min(1).max(MAX_COUNT),
  productName: Joi.string().max(150).allow('', null),
  // the same choice by id: resolved inside the workspace to the product / pillar it names
  productId: Joi.number().integer().positive().allow(null),
  pillarId: Joi.number().integer().positive().allow(null),
  pillarName: Joi.string().max(100).allow('', null),
  format: Joi.string().valid(...FORMATS).allow('', null),
});

const updateOpportunityStatusSchema = Joi.object({
  status: Joi.string().valid('approved', 'dismissed', 'suggested').required(),
});

const listOpportunitiesQuerySchema = Joi.object({
  status: Joi.string().valid(...STATUSES),
});

module.exports = { generateOpportunitiesSchema, updateOpportunityStatusSchema, listOpportunitiesQuerySchema };
