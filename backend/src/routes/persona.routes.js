const express = require('express');
const personaController = require('../controllers/persona.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const {
  createPersonaSchema,
  updatePersonaSchema,
  bulkCreatePersonasSchema,
} = require('../validators/persona.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/personas', requireFeature('personas'), personaController.list);
router.post('/:organizationId/personas', requireFeature('personas'), validate(createPersonaSchema), personaController.create);

router.post('/:organizationId/personas/generate', requireFeature('personas'), aiRateLimiter, creditGate('persona_generate'), personaController.generate);
router.post('/:organizationId/personas/bulk-create', requireFeature('personas'),
  validate(bulkCreatePersonasSchema),
  personaController.bulkCreate
);

router.get('/:organizationId/personas/:personaId', requireFeature('personas'), personaController.getOne);
router.patch('/:organizationId/personas/:personaId', requireFeature('personas'), validate(updatePersonaSchema), personaController.update);
router.delete('/:organizationId/personas/:personaId', requireFeature('personas'), personaController.remove);

module.exports = router;
