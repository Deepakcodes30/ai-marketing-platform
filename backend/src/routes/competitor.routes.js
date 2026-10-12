const express = require('express');
const competitorController = require('../controllers/competitor.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { createCompetitorSchema, bulkCreateCompetitorsSchema } = require('../validators/competitor.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/competitors', requireFeature('competitor_research'), competitorController.list);
router.post('/:organizationId/competitors', requireFeature('competitor_research'), validate(createCompetitorSchema), competitorController.create);

router.post('/:organizationId/competitors/suggest', requireFeature('competitor_research'), aiRateLimiter, creditGate('competitor_suggest'), competitorController.suggest);
router.post('/:organizationId/competitors/bulk-create', requireFeature('competitor_research'),
  validate(bulkCreateCompetitorsSchema),
  competitorController.bulkCreate
);

router.get('/:organizationId/competitors/:competitorId', requireFeature('competitor_research'), competitorController.getOne);
router.delete('/:organizationId/competitors/:competitorId', requireFeature('competitor_research'), competitorController.remove);
router.post('/:organizationId/competitors/:competitorId/analyze', requireFeature('competitor_research'), aiRateLimiter, creditGate('competitor_analyze'), competitorController.analyze);

module.exports = router;
