const express = require('express');
const controller = require('../controllers/optimization.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { updateSettingSchema } = require('../validators/optimization.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/optimization/thresholds', requireFeature('automated_optimization'), controller.getThresholds);
router.get('/:organizationId/optimization/settings', requireFeature('automated_optimization'), controller.getSettings);
router.patch(
  '/:organizationId/optimization/settings/:actionType',
  requireFeature('automated_optimization'),
  validate(updateSettingSchema),
  controller.updateSetting
);
router.get('/:organizationId/optimization/actions', requireFeature('automated_optimization'), controller.listActions);
router.get('/:organizationId/optimization/outcomes', requireFeature('automated_optimization'), controller.listOutcomes);
router.post('/:organizationId/optimization/outcomes/measure', requireFeature('automated_optimization'), controller.measureOutcomes);
router.post('/:organizationId/optimization/actions/:actionId/approve', requireFeature('automated_optimization'), controller.approveAndExecute);
router.post('/:organizationId/optimization/actions/:actionId/reject', requireFeature('automated_optimization'), controller.rejectAction);

module.exports = router;
