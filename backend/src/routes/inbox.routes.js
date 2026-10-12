const express = require('express');
const controller = require('../controllers/inbox.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { updateStatusSchema, sendReplySchema } = require('../validators/inbox.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/inbox', requireFeature('social_inbox'), controller.list);
router.post('/:organizationId/inbox/sync-now', requireFeature('social_inbox'), controller.syncNow);
router.patch('/:organizationId/inbox/:itemId/status', requireFeature('social_inbox'), validate(updateStatusSchema), controller.markStatus);
router.post('/:organizationId/inbox/:itemId/suggest-reply', requireFeature('social_inbox'), creditGate('inbox_suggest_reply'), controller.suggestReply);
router.post('/:organizationId/inbox/:itemId/send-reply', requireFeature('social_inbox'), validate(sendReplySchema), controller.sendReply);
router.patch('/:organizationId/inbox/:itemId/escalate', requireFeature('social_inbox'), controller.escalate);
router.post('/:organizationId/inbox/import-to-language-intel', requireFeature('social_inbox'), controller.importToLanguageIntel);

module.exports = router;
