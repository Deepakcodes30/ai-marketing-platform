// Every Admin panel route: signed in (authenticate) -> active administrator -> open admin session -> role allows it. All read from the database each time.
const access = require('../services/admin/access.service');
const catchAsync = require('../utils/catchAsync.util');
const AppError = require('../errors/AppError');
const roles = require('../services/admin/roles.service');

const contextOf = (req) => ({ ip: req.ip, userAgent: req.headers['user-agent'] });

// requireAdmin() = any administrator with a session; requireAdmin('pricing.view') = and a role that has that permission.
// req.admin.access says what they may do, for a service that shows or allows more to some roles.
const requireAdmin = (permission = null) => {
  if (permission) roles.assertKnown(permission);
  return catchAsync(async (req, res, next) => {
    const { member, session, access: allowed } = await access.resolveSession(req.user, req.headers['x-admin-session']);
    if (permission && !allowed.can(permission)) throw new AppError('Your role does not allow this.', 403, 'FORBIDDEN');
    req.admin = { member, session, access: allowed, user: req.user, ctx: { ...contextOf(req), sessionId: session.id } };
    next();
  });
};

module.exports = { requireAdmin, contextOf };
