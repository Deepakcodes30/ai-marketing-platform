const express = require('express');
const websiteImportController = require('../controllers/websiteImport.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { importWebsiteSchema, applyFieldsSchema } = require('../validators/websiteImport.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.post('/:organizationId/website-imports', requireFeature('website_import'),
  aiRateLimiter,
  validate(importWebsiteSchema),
  creditGate('website_import'), websiteImportController.create
);
router.get('/:organizationId/website-imports', requireFeature('website_import'), websiteImportController.list);
router.get('/:organizationId/website-imports/:importId', requireFeature('website_import'), websiteImportController.getOne);
router.post('/:organizationId/website-imports/:importId/apply', requireFeature('website_import'),
  validate(applyFieldsSchema),
  websiteImportController.applyToBrandProfile
);

module.exports = router;
