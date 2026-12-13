const { organizationHasFeature } = require('../services/plan.service');
const AppError = require('../errors/AppError');

// Usage: router.get('/:organizationId/hooks', requireFeature('hooks'), controller.list)
// Fails closed: no plan assigned, or an unrecognized feature key, both
// deny access rather than grant it. Every organization needs a real
// plan with the right features assigned for its routes to work - see
// the paired migration that backfills this for existing organizations.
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

// For a screen or action that several features open (online stores serve both Meta and Google reporting): any ONE of them is enough.
// Usage: router.get('/:organizationId/stores/connect-url', requireFeature.any(['meta_ads', 'google_ads']), controller.connectUrl)
requireFeature.any = (featureKeys) => async (req, res, next) => {
  try {
    for (const key of featureKeys) {
      if (await organizationHasFeature(req.params.organizationId, key)) return next();
    }
    return next(new AppError('This feature isn\'t included in your current plan. Upgrade to access it.', 403, 'FEATURE_NOT_INCLUDED'));
  } catch (err) {
    return next(err);
  }
};

module.exports = requireFeature;
