const express = require('express');
const controller = require('../controllers/customerLanguage.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { createEntrySchema, bulkCreateEntriesSchema } = require('../validators/customerLanguage.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/customer-language/entries', requireFeature('customer_language_intelligence'), controller.listEntries);
router.post('/:organizationId/customer-language/entries', requireFeature('customer_language_intelligence'), validate(createEntrySchema), controller.createEntry);
router.post('/:organizationId/customer-language/entries/bulk', requireFeature('customer_language_intelligence'),
  validate(bulkCreateEntriesSchema),
  controller.bulkCreateEntries
);
router.delete('/:organizationId/customer-language/entries/:entryId', requireFeature('customer_language_intelligence'), controller.deleteEntry);

router.post('/:organizationId/customer-language/analyze', requireFeature('customer_language_intelligence'), aiRateLimiter, creditGate('customer_language'), controller.analyze);
router.get('/:organizationId/customer-language/reports', requireFeature('customer_language_intelligence'), controller.listReports);

module.exports = router;
