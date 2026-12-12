const Joi = require('joi');

const connectQuerySchema = Joi.object({
  provider: Joi.string().trim().lowercase().pattern(/^[a-z]{1,30}$/).required(), // which store types exist is the registry's call (unknown ones answer 404)
  shop: Joi.string().trim().min(1).max(255).required().messages({ 'string.empty': 'Enter your store address.', 'any.required': 'Enter your store address.' }),
});
const sendingSchema = Joi.object({ sendToMeta: Joi.boolean().required() });

module.exports = { connectQuerySchema, sendingSchema };
