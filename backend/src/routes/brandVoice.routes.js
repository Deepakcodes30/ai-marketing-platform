const express = require('express');
const controller = require('../controllers/brandVoice.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { upsertBrandVoiceSchema, generateBrandVoiceSchema } = require('../validators/brandVoice.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/brand-voice', requireFeature('brand_voice'), controller.get);
router.put('/:organizationId/brand-voice', requireFeature('brand_voice'), validate(upsertBrandVoiceSchema), controller.upsert);
router.post('/:organizationId/brand-voice/generate', requireFeature('brand_voice'), aiRateLimiter, validate(generateBrandVoiceSchema), creditGate('brand_voice'), controller.generate);

router.get('/:organizationId/brand-voice/suggestions', requireFeature('brand_voice'), controller.suggestions);
router.post('/:organizationId/brand-voice/suggestions/:learningId/apply', requireFeature('brand_voice'), controller.applySuggestion);
router.post('/:organizationId/brand-voice/suggestions/:learningId/dismiss', requireFeature('brand_voice'), controller.dismissSuggestion);

module.exports = router;
