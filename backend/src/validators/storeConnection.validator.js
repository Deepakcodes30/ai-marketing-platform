const Joi = require('joi');

const connectQuerySchema = Joi.object({
  provider: Joi.string().trim().lowercase().pattern(/^[a-z]{1,30}$/).required(), // which store types exist is the registry's call (unknown ones answer 404)
  shop: Joi.string().trim().min(1).max(255).required().messages({ 'string.empty': 'Enter your store address.', 'any.required': 'Enter your store address.' }),
});
// Turning reporting ON needs the owner's explicit confirmation (that they read what is sent and may share it); turning it off needs nothing.
const sendingSchema = Joi.object({ sendToMeta: Joi.boolean().required(), confirmed: Joi.boolean().messages({ 'boolean.base': 'Confirm that you have read what is sent, and that you may share it, to turn this on.' }) }).custom((v, helpers) => (v.sendToMeta && v.confirmed !== true ? helpers.error('any.custom') : v)).messages({ 'any.custom': 'Confirm that you have read what is sent, and that you may share it, to turn this on.' });

const googleSendingSchema = Joi.object({ sendToGoogle: Joi.boolean().required(), confirmed: Joi.boolean().messages({ 'boolean.base': 'Confirm that you have read what is sent, and that you may share it, to turn this on.' }) }).custom((v, helpers) => (v.sendToGoogle && v.confirmed !== true ? helpers.error('any.custom') : v)).messages({ 'any.custom': 'Confirm that you have read what is sent, and that you may share it, to turn this on.' });
const googleSetupSchema = Joi.object({ adAccountId: Joi.number().integer().positive().allow(null), makePrimary: Joi.boolean().default(false) });

const metaSetupSchema = Joi.object({ adAccountId: Joi.number().integer().positive().required(), pixelId: Joi.string().trim().pattern(/^\d{5,30}$/).required() });

module.exports = { metaSetupSchema, connectQuerySchema, sendingSchema, googleSendingSchema, googleSetupSchema };
