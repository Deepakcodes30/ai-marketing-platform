const express = require('express');
const controller = require('../controllers/brandVoice.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { upsertBrandVoiceSchema } = require('../validators/brandVoice.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/brand-voice', controller.get);
router.put('/:organizationId/brand-voice', validate(upsertBrandVoiceSchema), controller.upsert);
router.post('/:organizationId/brand-voice/generate', aiRateLimiter, controller.generate);

module.exports = router;
