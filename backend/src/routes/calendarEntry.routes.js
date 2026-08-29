const express = require('express');
const controller = require('../controllers/calendarEntry.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const {
  createEntrySchema,
  updateEntrySchema,
  generateCalendarSchema,
  bulkCreateEntriesSchema,
  duplicateEntrySchema,
} = require('../validators/calendarEntry.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/calendar-entries', controller.list);
router.post('/:organizationId/calendar-entries', validate(createEntrySchema), controller.create);

router.post(
  '/:organizationId/calendar-entries/generate',
  aiRateLimiter,
  validate(generateCalendarSchema),
  controller.generate
);
router.post(
  '/:organizationId/calendar-entries/bulk-create',
  validate(bulkCreateEntriesSchema),
  controller.bulkCreate
);

router.get('/:organizationId/calendar-entries/:entryId', controller.getOne);
router.patch('/:organizationId/calendar-entries/:entryId', validate(updateEntrySchema), controller.update);
router.delete('/:organizationId/calendar-entries/:entryId', controller.remove);
router.post(
  '/:organizationId/calendar-entries/:entryId/duplicate',
  validate(duplicateEntrySchema),
  controller.duplicate
);
router.post('/:organizationId/calendar-entries/:entryId/regenerate', aiRateLimiter, controller.regenerate);

module.exports = router;
