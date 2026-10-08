const express = require('express');
const controller = require('../controllers/contentMemory.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { importPostsSchema, listQuerySchema } = require('../validators/contentMemory.validator');

const router = express.Router();
router.use(authenticate);

const feature = requireFeature('content_calendar');

router.get('/:organizationId/content-memory/external-posts', feature, validate(listQuerySchema, 'query'), controller.list);
router.post('/:organizationId/content-memory/external-posts', feature, validate(importPostsSchema), controller.importPosts);
router.post('/:organizationId/content-memory/sync', feature, controller.sync);
router.delete('/:organizationId/content-memory/external-posts/:postId', feature, controller.remove);

module.exports = router;
