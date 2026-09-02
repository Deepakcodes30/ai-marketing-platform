const express = require('express');
const controller = require('../controllers/marketingGoal.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { createGoalSchema, updateGoalSchema, createCheckinSchema } = require('../validators/marketingGoal.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/marketing-goals', requireFeature('marketing_goals'), controller.list);
router.post('/:organizationId/marketing-goals', requireFeature('marketing_goals'), validate(createGoalSchema), controller.create);

router.get('/:organizationId/marketing-goals/:goalId', requireFeature('marketing_goals'), controller.getOne);
router.patch('/:organizationId/marketing-goals/:goalId', requireFeature('marketing_goals'), validate(updateGoalSchema), controller.update);
router.delete('/:organizationId/marketing-goals/:goalId', requireFeature('marketing_goals'), controller.remove);
router.post('/:organizationId/marketing-goals/:goalId/checkins', requireFeature('marketing_goals'),
  validate(createCheckinSchema),
  controller.addCheckin
);
router.post('/:organizationId/marketing-goals/:goalId/auto-checkin', requireFeature('marketing_goals'), controller.addAutoCheckin);

module.exports = router;
