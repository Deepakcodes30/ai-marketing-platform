const Joi = require('joi');

const demographicsSchema = Joi.object({
  ageRange: Joi.string().max(50).allow('', null),
  gender: Joi.string().max(50).allow('', null),
  location: Joi.string().max(100).allow('', null),
  occupation: Joi.string().max(100).allow('', null),
  incomeLevel: Joi.string().max(50).allow('', null),
});

const stringArray = (max = 15) => Joi.array().items(Joi.string().max(300)).max(max);

const personaFieldsSchema = {
  name: Joi.string().min(1).max(150),
  demographics: demographicsSchema,
  goals: stringArray(),
  painPoints: stringArray(),
  desires: stringArray(),
  objections: stringArray(),
  buyingTriggers: stringArray(),
  buyingBarriers: stringArray(),
  preferredChannels: stringArray(),
  contentPreferences: stringArray(),
};

const createPersonaSchema = Joi.object({
  ...personaFieldsSchema,
  name: Joi.string().min(1).max(150).required(),
});

// isPrimary marks the main audience (at most one per business; setting it clears the previous one). It is accepted on update only.
const updatePersonaSchema = Joi.object({ ...personaFieldsSchema, isPrimary: Joi.boolean() }).min(1);

const bulkCreatePersonasSchema = Joi.object({
  personas: Joi.array().items(createPersonaSchema).min(1).max(10).required(),
});

module.exports = { createPersonaSchema, updatePersonaSchema, bulkCreatePersonasSchema };
