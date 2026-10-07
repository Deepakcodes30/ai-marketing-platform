const { verifyAccessToken } = require('../utils/jwt.util');
const { failure } = require('../utils/apiResponse.util');
const { User } = require('../models');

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

    req.user = user;
    next();
  } catch (err) {
    return failure(res, 'Invalid or expired token.', 401, 'UNAUTHORIZED');
  }
};

module.exports = authenticate;
