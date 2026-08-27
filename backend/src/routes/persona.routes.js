const express = require('express');
const personaController = require('../controllers/persona.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const {
  createPersonaSchema,
  updatePersonaSchema,
  bulkCreatePersonasSchema,
} = require('../validators/persona.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/personas', personaController.list);
router.post('/:organizationId/personas', validate(createPersonaSchema), personaController.create);

router.post('/:organizationId/personas/generate', aiRateLimiter, personaController.generate);
router.post(
  '/:organizationId/personas/bulk-create',
  validate(bulkCreatePersonasSchema),
  personaController.bulkCreate
);

router.get('/:organizationId/personas/:personaId', personaController.getOne);
router.patch('/:organizationId/personas/:personaId', validate(updatePersonaSchema), personaController.update);
router.delete('/:organizationId/personas/:personaId', personaController.remove);

module.exports = router;
