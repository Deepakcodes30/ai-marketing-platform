const express = require('express');
const controller = require('../controllers/creativeBrief.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { generateBriefSchema, listBriefsQuerySchema } = require('../validators/creativeBrief.validator');

const router = express.Router();
router.use(authenticate); // every route below this line is a protected route

const feature = requireFeature('creative_studio');

router.get('/:organizationId/creative-briefs', feature, validate(listBriefsQuerySchema, 'query'), controller.list);
router.post('/:organizationId/creative-briefs/generate', feature, aiRateLimiter, validate(generateBriefSchema), creditGate('creative_brief'), controller.generate);
router.get('/:organizationId/creative-briefs/:briefId', feature, controller.getOne);
router.delete('/:organizationId/creative-briefs/:briefId', feature, controller.remove);

module.exports = router;
