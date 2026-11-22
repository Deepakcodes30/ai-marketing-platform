const Joi = require('joi');

const assetParamsSchema = Joi.object({
  organizationId: Joi.number().integer().positive().required(),
  assetType: Joi.string().valid('creative', 'carousel', 'video').required(),
  assetId: Joi.number().integer().positive().required(),
});
const approvalSchema = Joi.object({ status: Joi.string().valid('approved', 'rejected', 'unreviewed').required() });
const listStatusQuerySchema = Joi.object({ assetType: Joi.string().valid('creative', 'carousel', 'video') });

module.exports = { assetParamsSchema, approvalSchema, listStatusQuerySchema };
