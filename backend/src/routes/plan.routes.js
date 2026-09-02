const express = require('express');
const controller = require('../controllers/plan.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const {
  createPlanSchema,
  updatePlanSchema,
  addFeatureSchema,
} = require('../validators/plan.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

// NOTE: plan/feature management is platform-level configuration, not
// scoped to a single organization's membership - this app doesn't yet
// have a platform-superadmin role distinct from per-organization
// owner/admin/editor, so right now these routes only require being
// logged in, not any specific privilege. Worth adding a real admin role
// before this is exposed to anyone beyond the platform operator.
router.get('/features', controller.listFeatures);
router.get('/plans', controller.listPlans);
router.get('/plans/:planId', controller.getPlan);
router.post('/plans', validate(createPlanSchema), controller.createPlan);
router.patch('/plans/:planId', validate(updatePlanSchema), controller.updatePlan);
router.delete('/plans/:planId', controller.deletePlan);
router.post('/plans/:planId/features', validate(addFeatureSchema), controller.addFeature);
router.delete('/plans/:planId/features/:featureKey', controller.removeFeature);

module.exports = router;
