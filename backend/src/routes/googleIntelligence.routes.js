const express = require('express');
const controller = require('../controllers/googleIntelligence.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { accountQuerySchema, termsQuerySchema, proposalsQuerySchema, accountBodySchema } = require('../validators/googleIntelligence.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

// Real per-ad, per-asset, search-term and landing-page performance, and what the data says to do about it. Same feature as the creative intelligence it extends.
const feature = requireFeature('google_creative_intelligence');
router.get('/:organizationId/google-intelligence/overview', feature, validate(accountQuerySchema, 'query'), controller.overview);
router.get('/:organizationId/google-intelligence/search-terms', feature, validate(termsQuerySchema, 'query'), controller.searchTerms);
router.get('/:organizationId/google-intelligence/creatives', feature, validate(accountQuerySchema, 'query'), controller.creatives);
router.post('/:organizationId/google-intelligence/sync', feature, validate(accountBodySchema), controller.sync);
router.post('/:organizationId/google-intelligence/proposals/generate', feature, aiRateLimiter, validate(accountBodySchema), creditGate('google_proposals'), controller.generate);
router.get('/:organizationId/google-intelligence/proposals', feature, validate(proposalsQuerySchema, 'query'), controller.list);
router.post('/:organizationId/google-intelligence/proposals/:proposalId/apply', feature, controller.apply);
router.post('/:organizationId/google-intelligence/proposals/:proposalId/dismiss', feature, controller.dismiss);

module.exports = router;
