const express = require('express');
const controller = require('../controllers/script.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { createScriptSchema, updateScriptSchema, generateScriptSchema } = require('../validators/script.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/scripts', controller.list);
router.post('/:organizationId/scripts', validate(createScriptSchema), controller.create);

router.post('/:organizationId/scripts/generate', aiRateLimiter, validate(generateScriptSchema), controller.generate);

router.patch('/:organizationId/scripts/:scriptId', validate(updateScriptSchema), controller.update);
router.delete('/:organizationId/scripts/:scriptId', controller.remove);

module.exports = router;
