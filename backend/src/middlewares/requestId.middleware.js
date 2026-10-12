const { runWithRequestId, newId } = require('../utils/requestContext.util');

// An id from a load balancer or the client is accepted only if it is a short, plain token: it ends up in log lines, so anything that could forge a
// log entry (newlines, spaces, long strings) is replaced with our own.
const SAFE_ID = /^[A-Za-z0-9_-]{8,64}$/;

module.exports = (req, res, next) => {
  const supplied = req.get('x-request-id');
  const id = supplied && SAFE_ID.test(supplied) ? supplied : newId('req');
  req.id = id;
  res.setHeader('X-Request-Id', id);
  runWithRequestId(id, next, { req }); // `req` lets paid provider calls be attributed to the business and route (see requestContext.util)
};
