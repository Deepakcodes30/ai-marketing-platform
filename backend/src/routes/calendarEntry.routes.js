const express = require('express');
const controller = require('../controllers/calendarEntry.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter, uploadRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { uploadSocialMedia } = require('../middlewares/upload.middleware');
const {
  createEntrySchema,
  updateEntrySchema,
  generateCalendarSchema,
  bulkCreateEntriesSchema,
  duplicateEntrySchema,
} = require('../validators/calendarEntry.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

// multipart/form-data can't carry a real array, so a multi-platform
// selection arrives as a JSON string in the same field - parsed here,
// before validation runs, so Joi sees a real array rather than rejecting
// a raw string.
const parsePlatformsField = (req, res, next) => {
  if (typeof req.body.platforms === 'string') {
    try {
      req.body.platforms = JSON.parse(req.body.platforms);
    } catch {
      req.body.platforms = [req.body.platforms];
    }
  }
  next();
};

router.get('/:organizationId/calendar-entries', requireFeature('content_calendar'), controller.list);
router.post(
  '/:organizationId/calendar-entries',
  requireFeature('content_calendar'),
  uploadRateLimiter,
  uploadSocialMedia('media'),
  parsePlatformsField,
  validate(createEntrySchema),
  controller.create
);

router.post('/:organizationId/calendar-entries/generate', requireFeature('content_calendar'),
  aiRateLimiter,
  validate(generateCalendarSchema),
  creditGate('calendar_generate'), controller.generate
);
router.post('/:organizationId/calendar-entries/bulk-create', requireFeature('content_calendar'),
  validate(bulkCreateEntriesSchema),
  controller.bulkCreate
);

router.get('/:organizationId/calendar-entries/:entryId', requireFeature('content_calendar'), controller.getOne);
router.patch('/:organizationId/calendar-entries/:entryId', requireFeature('content_calendar'), validate(updateEntrySchema), controller.update);
router.delete('/:organizationId/calendar-entries/:entryId', requireFeature('content_calendar'), controller.remove);
router.delete('/:organizationId/calendar-entries', requireFeature('content_calendar'), controller.removeRange);
router.post('/:organizationId/calendar-entries/:entryId/duplicate', requireFeature('content_calendar'),
  validate(duplicateEntrySchema),
  controller.duplicate
);
router.post('/:organizationId/calendar-entries/:entryId/regenerate', requireFeature('content_calendar'), aiRateLimiter, creditGate('calendar_regenerate'), controller.regenerate);

module.exports = router;
