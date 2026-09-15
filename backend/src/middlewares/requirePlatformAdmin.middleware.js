const { failure } = require('../utils/apiResponse.util');

// For genuinely platform-level operations (plan/pricing management,
// global feature configuration) - not organization-level actions.
// Requires authenticate to have already run and attached req.user.
const requirePlatformAdmin = (req, res, next) => {
  if (!req.user?.isPlatformAdmin) {
    return failure(res, 'This action requires platform administrator access.', 403, 'FORBIDDEN');
  }
  next();
};

module.exports = requirePlatformAdmin;
