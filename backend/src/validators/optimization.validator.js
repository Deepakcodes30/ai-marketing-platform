const Joi = require('joi');

const updateSettingSchema = Joi.object({
  approvalLevel: Joi.string().valid('manual', 'ai_recommends', 'ai_executes').required(),
});

module.exports = { updateSettingSchema };
