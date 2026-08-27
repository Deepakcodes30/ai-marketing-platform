const Joi = require('joi');

const askQuestionSchema = Joi.object({
  question: Joi.string().min(3).max(500).required(),
});

module.exports = { askQuestionSchema };
