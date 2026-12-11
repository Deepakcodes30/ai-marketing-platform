const Joi = require('joi');
const { websitePattern, websiteMessage } = require('./shared.validator');

const variantSchema = Joi.object({
  id: Joi.number().integer(), // present when updating an existing variant
  name: Joi.string().min(1).max(150).required(),
  price: Joi.number().min(0).allow(null),
  inventory: Joi.number().integer().min(0).allow(null),
  imageUrl: Joi.string().uri().max(255).allow('', null),
});

const createProductSchema = Joi.object({
  name: Joi.string().min(1).max(200).required(),
  description: Joi.string().max(2000).allow('', null),
  price: Joi.number().min(0).allow(null),
  cost: Joi.number().min(0).allow(null),
  category: Joi.string().max(100).allow('', null),
  features: Joi.array().items(Joi.string().max(200)).max(20),
  benefits: Joi.array().items(Joi.string().max(200)).max(20),
  usp: Joi.string().max(1000).allow('', null),
  targetAudience: Joi.string().max(500).allow('', null),
  inventory: Joi.number().integer().min(0).allow(null),
  url: Joi.string().pattern(websitePattern).allow('', null).messages({
    'string.pattern.base': websiteMessage,
  }),
  variants: Joi.array().items(variantSchema).max(30),
});

const updateProductSchema = Joi.object({
  name: Joi.string().min(1).max(200),
  description: Joi.string().max(2000).allow('', null),
  price: Joi.number().min(0).allow(null),
  cost: Joi.number().min(0).allow(null),
  category: Joi.string().max(100).allow('', null),
  features: Joi.array().items(Joi.string().max(200)).max(20),
  benefits: Joi.array().items(Joi.string().max(200)).max(20),
  usp: Joi.string().max(1000).allow('', null),
  targetAudience: Joi.string().max(500).allow('', null),
  inventory: Joi.number().integer().min(0).allow(null),
  url: Joi.string().pattern(websitePattern).allow('', null).messages({
    'string.pattern.base': websiteMessage,
  }),
  variants: Joi.array().items(variantSchema).max(30),
}).min(1);

const importProductsSchema = Joi.object({
  websiteUrl: Joi.string().pattern(websitePattern).required().messages({
    'string.pattern.base': websiteMessage,
  }),
});

const importTextSchema = Joi.object({
  text: Joi.string().min(20).max(12000).required(),
});

// An import carries the pictures it found (their addresses on the other shop); the server copies them into our own storage.
const importedProductSchema = createProductSchema.keys({
  images: Joi.array().items(Joi.string().uri({ scheme: ['http', 'https'] }).max(2000)).max(8),
  variants: Joi.array().items(variantSchema.keys({ imageUrl: Joi.string().uri({ scheme: ['http', 'https'] }).max(2000).allow('', null) })).max(30),
});

const bulkCreateProductsSchema = Joi.object({
  products: Joi.array().items(importedProductSchema).min(1).max(20).required(),
});

module.exports = {
  createProductSchema,
  updateProductSchema,
  importProductsSchema,
  importTextSchema,
  bulkCreateProductsSchema,
};
