const express = require('express');
const controller = require('../controllers/hook.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const {
  createHookSchema,
  updateHookSchema,
  generateHooksSchema,
  bulkCreateHooksSchema,
} = require('../validators/hook.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/hooks', requireFeature('hooks'), controller.list);
router.post('/:organizationId/hooks', requireFeature('hooks'), validate(createHookSchema), controller.create);

router.post('/:organizationId/hooks/generate', requireFeature('hooks'), aiRateLimiter, validate(generateHooksSchema), creditGate('hook_generate'), controller.generate);
router.post('/:organizationId/hooks/bulk-create', requireFeature('hooks'), validate(bulkCreateHooksSchema), controller.bulkCreate);

router.patch('/:organizationId/hooks/:hookId', requireFeature('hooks'), validate(updateHookSchema), controller.update);
router.delete('/:organizationId/hooks/:hookId', requireFeature('hooks'), controller.remove);

module.exports = router;
