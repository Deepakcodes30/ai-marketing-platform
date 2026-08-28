const Joi = require('joi');

const generateStrategySchema = Joi.object({
  goal: Joi.string().min(5).max(1000).required(),
});

module.exports = { generateStrategySchema };
