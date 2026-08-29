const express = require('express');
const controller = require('../controllers/hook.controller');
const authenticate = require('../middlewares/authenticate.middleware');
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

router.get('/:organizationId/hooks', controller.list);
router.post('/:organizationId/hooks', validate(createHookSchema), controller.create);

router.post('/:organizationId/hooks/generate', aiRateLimiter, validate(generateHooksSchema), controller.generate);
router.post('/:organizationId/hooks/bulk-create', validate(bulkCreateHooksSchema), controller.bulkCreate);

router.patch('/:organizationId/hooks/:hookId', validate(updateHookSchema), controller.update);
router.delete('/:organizationId/hooks/:hookId', controller.remove);

module.exports = router;
