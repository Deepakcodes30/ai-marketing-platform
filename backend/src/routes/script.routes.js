const express = require('express');
const controller = require('../controllers/script.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { createScriptSchema, updateScriptSchema, generateScriptSchema } = require('../validators/script.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/scripts', requireFeature('scripts'), controller.list);
router.post('/:organizationId/scripts', requireFeature('scripts'), validate(createScriptSchema), controller.create);

router.post('/:organizationId/scripts/generate', requireFeature('scripts'), aiRateLimiter, validate(generateScriptSchema), creditGate('script_generate'), controller.generate);

router.patch('/:organizationId/scripts/:scriptId', requireFeature('scripts'), validate(updateScriptSchema), controller.update);
router.delete('/:organizationId/scripts/:scriptId', requireFeature('scripts'), controller.remove);

module.exports = router;
