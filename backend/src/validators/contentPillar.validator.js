const Joi = require('joi');

const pillarFields = {
  name: Joi.string().min(1).max(100),
  description: Joi.string().max(1000).allow('', null),
  objective: Joi.string().max(500).allow('', null),
  exampleTopics: Joi.array().items(Joi.string().max(200)).max(10),
};

const createPillarSchema = Joi.object({ ...pillarFields, name: Joi.string().min(1).max(100).required() });
const updatePillarSchema = Joi.object(pillarFields).min(1);
const bulkCreatePillarsSchema = Joi.object({
  pillars: Joi.array().items(createPillarSchema).min(1).max(10).required(),
});

module.exports = { createPillarSchema, updatePillarSchema, bulkCreatePillarsSchema };
