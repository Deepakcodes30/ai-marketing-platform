const express = require('express');
const competitorController = require('../controllers/competitor.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { createCompetitorSchema, bulkCreateCompetitorsSchema } = require('../validators/competitor.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/competitors', competitorController.list);
router.post('/:organizationId/competitors', validate(createCompetitorSchema), competitorController.create);

router.post('/:organizationId/competitors/suggest', aiRateLimiter, competitorController.suggest);
router.post(
  '/:organizationId/competitors/bulk-create',
  validate(bulkCreateCompetitorsSchema),
  competitorController.bulkCreate
);

router.get('/:organizationId/competitors/:competitorId', competitorController.getOne);
router.delete('/:organizationId/competitors/:competitorId', competitorController.remove);
router.post('/:organizationId/competitors/:competitorId/analyze', aiRateLimiter, competitorController.analyze);

module.exports = router;
