const Joi = require('joi');

const ledgerQuerySchema = Joi.object({ platform: Joi.string().valid('google', 'meta', 'organic'), status: Joi.string().valid('hypothesis', 'supported', 'confirmed', 'contradicted', 'retired'), kind: Joi.string().valid('WORKED', 'FAILED') });
const assessBodySchema = Joi.object({ adAccountId: Joi.number().integer().positive(), platform: Joi.string().valid('google', 'meta') });
const applicationsQuerySchema = Joi.object({ targetType: Joi.string().valid('google_campaign_draft', 'meta_campaign_draft').required(), targetId: Joi.number().integer().positive().required() });
const retryProvenanceBodySchema = Joi.object({ targetType: Joi.string().valid('google_campaign_draft', 'meta_campaign_draft').required(), targetId: Joi.number().integer().positive().required() });

module.exports = { ledgerQuerySchema, assessBodySchema, applicationsQuerySchema, retryProvenanceBodySchema };
