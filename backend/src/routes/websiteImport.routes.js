const express = require('express');
const websiteImportController = require('../controllers/websiteImport.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { importWebsiteSchema, applyFieldsSchema } = require('../validators/websiteImport.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.post(
  '/:organizationId/website-imports',
  aiRateLimiter,
  validate(importWebsiteSchema),
  websiteImportController.create
);
router.get('/:organizationId/website-imports', websiteImportController.list);
router.get('/:organizationId/website-imports/:importId', websiteImportController.getOne);
router.post(
  '/:organizationId/website-imports/:importId/apply',
  validate(applyFieldsSchema),
  websiteImportController.applyToBrandProfile
);

module.exports = router;
