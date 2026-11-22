const AppError = require('../errors/AppError');
const { redactMessage, summarizeHttpError } = require('../utils/httpErrorLog.util');
const { getRequestId } = require('../utils/requestContext.util');
const schemaStatus = require('../services/schemaStatus.service');

// An unexpected error, described without dumping the error object: database errors carry the SQL and its parameter values (emails, hashes), axios errors
// carry request headers with access tokens. The message is redacted and the stack (frames only) is kept so the failure can still be found.
const logUnexpected = (err, req) => {
  const stack = String((err && err.stack) || '').split('\n').filter((l) => /^\s+at /.test(l)).slice(0, 8).map((l) => l.trim());
  console.error(JSON.stringify({
    event: 'unhandled_error',
    requestId: (req && req.id) || getRequestId(),
    method: req && req.method,
    path: req && req.originalUrl ? req.originalUrl.split('?')[0] : undefined,
    ...(err && (err.isAxiosError || err.response) ? summarizeHttpError(err) : { errorType: (err && err.name) || 'Error', code: typeof (err && err.code) === 'string' ? err.code : undefined, message: redactMessage(err && err.message) }),
    stack,
  }));
};

const errorHandler = async (err, req, res, next) => {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      data: null,
      error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) },
      meta: null,
    });
  }

  logUnexpected(err, req);

  // The code is newer than the database (a migration was never run): say so, instead of a generic failure the page can only answer with "Try again".
  if (schemaStatus.isSchemaError(err)) {
    const status = await schemaStatus.check({ force: true }).catch(() => null);
    const message = schemaStatus.describe(status) || `The database needs updating for this version of the app. Run "${schemaStatus.FIX}" in the backend folder, then restart the server.`;
    console.error(`[database] ${message}`);
    return res.status(503).json({ success: false, data: null, error: { code: 'SCHEMA_OUT_OF_DATE', message }, meta: null });
  }

  return res.status(500).json({
    success: false,
    data: null,
    error: { code: 'INTERNAL_ERROR', message: 'Something went wrong.' },
    meta: null,
  });
};

module.exports = errorHandler;
