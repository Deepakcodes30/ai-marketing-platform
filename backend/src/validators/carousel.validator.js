const Joi = require('joi');

const generateCarouselSchema = Joi.object({
  topic: Joi.string().min(5).max(300).required(),
  pillarName: Joi.string().max(100).allow('', null),
  productName: Joi.string().max(150).allow('', null),
  useProductPhotoForCover: Joi.boolean().default(false),
});

module.exports = { generateCarouselSchema };
