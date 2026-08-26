const success = (res, data = null, meta = null, statusCode = 200) => {
  return res.status(statusCode).json({ success: true, data, error: null, meta });
};

const failure = (res, message, statusCode = 400, code = 'BAD_REQUEST') => {
  return res.status(statusCode).json({
    success: false,
    data: null,
    error: { code, message },
    meta: null,
  });
};

module.exports = { success, failure };
