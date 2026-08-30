const Joi = require('joi');

const generateVideoSchema = Joi.object({
  scriptId: Joi.number().integer().allow(null, ''),
  topic: Joi.string().max(300).allow('', null),
  scriptType: Joi.string()
    .valid('reels', 'tiktok', 'shorts', 'ugc', 'founder_video', 'product_demo', 'educational', 'testimonial')
    .allow('', null),
  // Arrives as a string from multipart form-data, not a real boolean.
  includeVoiceover: Joi.string().valid('true', 'false').default('false'),
  includeCaptions: Joi.string().valid('true', 'false').default('true'),
});

module.exports = { generateVideoSchema };
