const express = require('express');
const controller = require('../controllers/adAsset.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { approvalSchema, listStatusQuerySchema } = require('../validators/adAsset.validator');

const router = express.Router();
router.use(authenticate);

// Whether each asset may be used in ads, and a person's approve / reject decision. Not plan-gated: it applies to whatever the workspace has already made.
router.get('/:organizationId/ad-assets', validate(listStatusQuerySchema, 'query'), controller.list);
router.patch('/:organizationId/ad-assets/:assetType/:assetId/approval', validate(approvalSchema), controller.setApproval);

module.exports = router;
