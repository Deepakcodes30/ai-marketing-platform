const express = require('express');
const controller = require('../controllers/customerLanguage.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { createEntrySchema, bulkCreateEntriesSchema } = require('../validators/customerLanguage.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/customer-language/entries', controller.listEntries);
router.post('/:organizationId/customer-language/entries', validate(createEntrySchema), controller.createEntry);
router.post(
  '/:organizationId/customer-language/entries/bulk',
  validate(bulkCreateEntriesSchema),
  controller.bulkCreateEntries
);
router.delete('/:organizationId/customer-language/entries/:entryId', controller.deleteEntry);

router.post('/:organizationId/customer-language/analyze', aiRateLimiter, controller.analyze);
router.get('/:organizationId/customer-language/reports', controller.listReports);

module.exports = router;
