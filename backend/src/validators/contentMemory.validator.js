const Joi = require('joi');

const importPostsSchema = Joi.object({
  posts: Joi.array().items(Joi.object({
    text: Joi.string().min(5).max(3000).required(),
    platform: Joi.string().max(30).default('other'),
    publishedAt: Joi.date().iso().allow(null),
    url: Joi.string().uri().max(500).allow('', null),
    topic: Joi.string().max(200).allow('', null),
  })).min(1).max(100).required(),
});
const listQuerySchema = Joi.object({ limit: Joi.number().integer().min(1).max(200) });

module.exports = { importPostsSchema, listQuerySchema };
