const Joi = require('joi');

const setOrganizationPlanSchema = Joi.object({
  planId: Joi.number().integer().allow(null).required(),
});

module.exports = { setOrganizationPlanSchema };
