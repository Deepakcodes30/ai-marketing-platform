const express = require('express');
const controller = require('../controllers/plan.controller');
const authenticate = require('../middlewares/authenticate.middleware');

const router = express.Router();

// NOTE: authenticate is applied inline per-route below, NOT as a blanket
// router.use(authenticate) - this router is mounted at root ('/'),
// sharing that mount point with the public Meta OAuth callback routes.
// A path-less router.use(authenticate) here would intercept EVERY
// request that merely passes through this router looking for a match,
// including ones meant for those sibling callback routes, before Express
// ever checks whether the path actually matches one of this router's own
// routes - exactly the bug that broke the Meta Ads OAuth callback.
router.get('/features', authenticate, controller.listFeatures);
router.get('/plans', authenticate, controller.listPlans);
router.get('/plans/:planId', authenticate, controller.getPlan);
// Plans are changed in the Admin panel (routes/admin.routes.js), where a change is versioned, dated and logged. This file only reads.

module.exports = router;
