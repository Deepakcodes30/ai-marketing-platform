const express = require('express');
const controller = require('../controllers/inbox.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { updateStatusSchema, sendReplySchema } = require('../validators/inbox.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/inbox', controller.list);
router.post('/:organizationId/inbox/sync-now', controller.syncNow);
router.patch('/:organizationId/inbox/:itemId/status', validate(updateStatusSchema), controller.markStatus);
router.post('/:organizationId/inbox/:itemId/suggest-reply', controller.suggestReply);
router.post('/:organizationId/inbox/:itemId/send-reply', validate(sendReplySchema), controller.sendReply);
router.patch('/:organizationId/inbox/:itemId/escalate', controller.escalate);
router.post('/:organizationId/inbox/import-to-language-intel', controller.importToLanguageIntel);

module.exports = router;
