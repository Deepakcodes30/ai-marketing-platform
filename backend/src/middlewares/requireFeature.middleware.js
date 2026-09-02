const { organizationHasFeature } = require('../services/plan.service');
const AppError = require('../errors/AppError');

// Usage: router.get('/:organizationId/hooks', requireFeature('hooks'), controller.list)
// Fails open by design: no plan assigned to an organization, or an
// unrecognized feature key, both grant access rather than deny it - this
// is what makes it safe to wire onto real routes immediately without
// disrupting current usage. Nothing is actually gated until a plan is
// deliberately created, given features, and assigned to an organization.
const requireFeature = (featureKey) => async (req, res, next) => {
  try {
    const organizationId = req.params.organizationId;
    const hasAccess = await organizationHasFeature(organizationId, featureKey);
    if (!hasAccess) {
      return next(
        new AppError(
          'This feature isn\'t included in your current plan. Upgrade to access it.',
          403,
          'FEATURE_NOT_INCLUDED'
        )
      );
    }
    next();
  } catch (err) {
    next(err);
  }
};

module.exports = requireFeature;
