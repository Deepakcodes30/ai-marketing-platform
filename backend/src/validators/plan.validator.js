const Joi = require('joi');

const createPlanSchema = Joi.object({
  name: Joi.string().min(1).max(100).required(),
  description: Joi.string().max(1000).allow('', null),
  priceMonthly: Joi.number().min(0).allow(null),
  isActive: Joi.boolean(),
});

const updatePlanSchema = Joi.object({
  name: Joi.string().min(1).max(100),
  description: Joi.string().max(1000).allow('', null),
  priceMonthly: Joi.number().min(0).allow(null),
  isActive: Joi.boolean(),
}).min(1);

const addFeatureSchema = Joi.object({
  featureKey: Joi.string().required(),
});

const setOrganizationPlanSchema = Joi.object({
  planId: Joi.number().integer().allow(null).required(),
});

module.exports = { createPlanSchema, updatePlanSchema, addFeatureSchema, setOrganizationPlanSchema };
