const Joi = require('joi');

const { GOAL_STATUSES } = require('../utils/goalStatus.util');

const METRICS = ['revenue', 'customers', 'leads', 'roas', 'cac', 'website_traffic', 'social_growth', 'engagement'];

const createGoalSchema = Joi.object({
  metric: Joi.string().valid(...METRICS).required(),
  targetValue: Joi.number().positive().required(),
  startDate: Joi.date().iso().allow(null),
  targetDate: Joi.date().iso().allow(null),
});

const updateGoalSchema = Joi.object({
  targetValue: Joi.number().positive(),
  startDate: Joi.date().iso().allow(null),
  targetDate: Joi.date().iso().allow(null),
  status: Joi.string().valid(...GOAL_STATUSES),
}).min(1);

const createCheckinSchema = Joi.object({
  actualValue: Joi.number().min(0).required(),
  note: Joi.string().max(500).allow('', null),
  recordedAt: Joi.date().iso().allow(null),
});

module.exports = { createGoalSchema, updateGoalSchema, createCheckinSchema, METRICS };
