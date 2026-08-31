const express = require('express');
const controller = require('../controllers/marketingGoal.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { createGoalSchema, updateGoalSchema, createCheckinSchema } = require('../validators/marketingGoal.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/marketing-goals', controller.list);
router.post('/:organizationId/marketing-goals', validate(createGoalSchema), controller.create);

router.get('/:organizationId/marketing-goals/:goalId', controller.getOne);
router.patch('/:organizationId/marketing-goals/:goalId', validate(updateGoalSchema), controller.update);
router.delete('/:organizationId/marketing-goals/:goalId', controller.remove);
router.post(
  '/:organizationId/marketing-goals/:goalId/checkins',
  validate(createCheckinSchema),
  controller.addCheckin
);
router.post('/:organizationId/marketing-goals/:goalId/auto-checkin', controller.addAutoCheckin);

module.exports = router;
