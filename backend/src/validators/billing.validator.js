const Joi = require('joi');

const profileSchema = Joi.object({
  legalName: Joi.string().trim().min(2).max(200).required(),
  gstin: Joi.string().trim().uppercase().length(15).allow('', null),
  stateCode: Joi.string().pattern(/^(0[1-9]|[12][0-9]|3[0-8]|97|99)$/).required(),
  address: Joi.string().trim().min(5).max(500).required(),
  email: Joi.string().trim().email().max(255).required(),
});

const checkoutSchema = Joi.object({
  kind: Joi.string().valid('plan', 'topup').required(),
  item: Joi.string().trim().max(40).required(),
  months: Joi.number().integer().valid(1, 3, 6, 12).default(1),
  acknowledgeForfeit: Joi.boolean().default(false),
});

const confirmSchema = Joi.object({
  orderId: Joi.string().max(80).required(),
  paymentId: Joi.string().max(80).required(),
  signature: Joi.string().max(200).required(),
});

module.exports = { profileSchema, checkoutSchema, confirmSchema };
