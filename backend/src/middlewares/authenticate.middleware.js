const { verifyAccessToken } = require('../utils/jwt.util');
const { failure } = require('../utils/apiResponse.util');
const { User, OrganizationMember } = require('../models');
const accountStatus = require('../services/accountStatus.service');

// The business an address names (/organizations/12/..., /brand-profile/12), read the way the database will read it.
const businessIn = (url) => {
  const m = /\/(?:organizations|brand-profile)\/([^/?#]+)/.exec(String(url || ''));
  if (!m) return null;
  let text = m[1];
  try { text = decodeURIComponent(text); } catch { /* malformed: as it is */ }
  const id = parseInt(text, 10);
  return id > 0 ? id : null;
};

// Apply this to any router (or individual route) that should require login.
// On success it attaches the current user to req.user.
const authenticate = async (req, res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;

  if (!token) {
    return failure(res, 'Authentication required.', 401, 'UNAUTHORIZED');
  }

  try {
    const payload = verifyAccessToken(token);
    const user = await User.findByPk(payload.sub);

    if (!user) {
      return failure(res, 'User no longer exists.', 401, 'UNAUTHORIZED');
    }

    // Covers sessions that were already open when verification became mandatory: they stop working at once, not when the access token expires.
    if (!user.isEmailVerified) {
      return failure(res, 'Please verify your email address to continue.', 403, 'EMAIL_NOT_VERIFIED');
    }

    if (user.status === accountStatus.SUSPENDED) {
      const err = accountStatus.personError();
      return failure(res, err.message, err.statusCode, err.code);
    }

    // A suspended business is closed to its members here, before any plan check or credit is involved. Anyone else is told nothing (the service answers "not found").
    const organizationId = businessIn(req.originalUrl);
    if (organizationId && await accountStatus.isBusinessSuspended(organizationId)
      && await OrganizationMember.findOne({ where: { organizationId, userId: user.id }, attributes: ['id'] })) {
      const err = accountStatus.businessError();
      return failure(res, err.message, err.statusCode, err.code);
    }

    req.user = user;
    next();
  } catch (err) {
    return failure(res, 'Invalid or expired token.', 401, 'UNAUTHORIZED');
  }
};

module.exports = authenticate;
