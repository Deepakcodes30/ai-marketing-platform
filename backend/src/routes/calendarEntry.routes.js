const express = require('express');
const controller = require('../controllers/calendarEntry.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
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

router.get('/:organizationId/calendar-entries', requireFeature('content_calendar'), controller.list);
router.post('/:organizationId/calendar-entries', requireFeature('content_calendar'), validate(createEntrySchema), controller.create);

router.post('/:organizationId/calendar-entries/generate', requireFeature('content_calendar'),
  aiRateLimiter,
  validate(generateCalendarSchema),
  controller.generate
);
router.post('/:organizationId/calendar-entries/bulk-create', requireFeature('content_calendar'),
  validate(bulkCreateEntriesSchema),
  controller.bulkCreate
);

router.get('/:organizationId/calendar-entries/:entryId', requireFeature('content_calendar'), controller.getOne);
router.patch('/:organizationId/calendar-entries/:entryId', requireFeature('content_calendar'), validate(updateEntrySchema), controller.update);
router.delete('/:organizationId/calendar-entries/:entryId', requireFeature('content_calendar'), controller.remove);
router.post('/:organizationId/calendar-entries/:entryId/duplicate', requireFeature('content_calendar'),
  validate(duplicateEntrySchema),
  controller.duplicate
);
router.post('/:organizationId/calendar-entries/:entryId/regenerate', requireFeature('content_calendar'), aiRateLimiter, controller.regenerate);

module.exports = router;
