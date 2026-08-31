const Joi = require('joi');

const updateStatusSchema = Joi.object({
  status: Joi.string().valid('unread', 'read', 'replied', 'archived').required(),
});

const sendReplySchema = Joi.object({
  reply: Joi.string().min(1).max(2000).required(),
});

module.exports = { updateStatusSchema, sendReplySchema };
