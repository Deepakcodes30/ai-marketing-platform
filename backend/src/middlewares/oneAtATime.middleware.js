// The same person asking for exactly the same paid AI work while it is still being made (a double click, a second tab, a reload and another click) gets "already being made"
// instead of a second bill. Only identical requests, and only until the first one has finished: asking again afterwards works as always.
// The claim is a database row, so it holds across servers. If the database cannot be asked, the request goes ahead: this is a saving, not a permission.
const crypto = require('crypto');
const { Op } = require('sequelize');
const AppError = require('../errors/AppError');

const STALE_MS = 15 * 60 * 1000; // a claim left behind by a server that stopped; no request legitimately runs longer

const filesOf = (req) => (req.file ? [req.file] : Array.isArray(req.files) ? req.files : Object.values(req.files || {}).flat()).filter(Boolean);
const keyOf = (req) => {
  const hash = crypto.createHash('sha256');
  hash.update(JSON.stringify([req.method, req.originalUrl, req.body || null]));
  for (const f of filesOf(req)) { hash.update(String(f.fieldname)); if (f.buffer) hash.update(f.buffer); else hash.update(String(f.path || f.size)); }
  return `ai:${req.user.id}:${hash.digest('hex')}`;
};

const claim = async (key) => {
  const { IdempotencyKey } = require('../models');
  try { return await IdempotencyKey.create({ key, status: 'pending' }); } catch (err) { if (err.name !== 'SequelizeUniqueConstraintError') throw err; }
  const [taken] = await IdempotencyKey.update({ status: 'pending' }, { where: { key, updatedAt: { [Op.lt]: new Date(Date.now() - STALE_MS) } } });
  return taken ? IdempotencyKey.findOne({ where: { key } }) : null;
};

const oneAtATime = async (req, res, next) => {
  if (!req.user) return next();
  let row;
  try { row = await claim(keyOf(req)); } catch (err) { console.error(JSON.stringify({ event: 'duplicate_check_unavailable', errorType: err && err.name })); return next(); }
  if (!row) return next(new AppError('This is already being made. Wait for it to finish.', 409, 'OPERATION_IN_PROGRESS'));
  // released when the work has answered, not when the browser hangs up: the work goes on after that, and so must the protection
  const end = res.end;
  let done = false;
  res.end = function releaseThenEnd(...args) {
    if (done) return end.apply(this, args);
    done = true;
    row.destroy().catch(() => {}).finally(() => end.apply(this, args));
    return this;
  };
  return next();
};

module.exports = { oneAtATime, keyOf };
