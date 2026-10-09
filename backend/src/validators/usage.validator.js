const Joi = require('joi');

// Loose on purpose: the service drops anything malformed, so a bad event never fails the whole batch.
const recordUsageSchema = Joi.object({
  events: Joi.array().items(Joi.any()).max(200).required(),
});

module.exports = { recordUsageSchema };
