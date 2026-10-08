const express = require('express');
const controller = require('../controllers/contentDna.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { postsQuerySchema, importBodySchema } = require('../validators/contentDna.validator');

const router = express.Router();

router.use(authenticate);

// Content DNA: what this brand's own published posts show works, and whether following it helps.
router.get('/:organizationId/content-dna', controller.overview);
router.get('/:organizationId/content-dna/posts', validate(postsQuerySchema, 'query'), controller.posts);
router.post('/:organizationId/content-dna/refresh', controller.refresh);
router.post('/:organizationId/content-dna/import', validate(importBodySchema), controller.importHistory);

module.exports = router;
