// Every Admin panel route: signed in (authenticate) -> active administrator -> open admin session -> role allows it. All read from the database each time.
const access = require('../services/admin/access.service');
const catchAsync = require('../utils/catchAsync.util');
const AppError = require('../errors/AppError');
const { can } = require('../config/adminRoles');

const contextOf = (req) => ({ ip: req.ip, userAgent: req.headers['user-agent'] });

// requireAdmin() = any administrator with a session; requireAdmin('pricing.view') = and a role that has that permission.
const requireAdmin = (permission = null) => catchAsync(async (req, res, next) => {
  const { member, session } = await access.resolveSession(req.user, req.headers['x-admin-session']);
  if (permission && !can(member.role, permission)) throw new AppError('Your role does not allow this.', 403, 'FORBIDDEN');
  req.admin = { member, session, user: req.user, ctx: { ...contextOf(req), sessionId: session.id } };
  next();
});

module.exports = { requireAdmin, contextOf };
