const { failure } = require('../utils/apiResponse.util');

const validate = (schema, property = 'body') => (req, res, next) => {
  const { error, value } = schema.validate(req[property], {
    abortEarly: false,
    stripUnknown: true,
  });

  if (error) {
    const message = error.details.map((d) => d.message).join(', ');
    return failure(res, message, 422, 'VALIDATION_ERROR');
  }

  req[property] = value;
  next();
};

module.exports = validate;
