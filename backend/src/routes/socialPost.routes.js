const express = require('express');
const controller = require('../controllers/socialPost.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { uploadRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { uploadSocialMedia } = require('../middlewares/upload.middleware');
const { publishSourceSchema, createSocialPostSchema, updateSocialPostSchema, fromCaptionSchema, resolvePublishSchema } = require('../validators/socialPost.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/social-posts', requireFeature('social_scheduler'), controller.list);
router.post('/:organizationId/social-posts', requireFeature('social_scheduler'),
  uploadRateLimiter,
  uploadSocialMedia('media'),
  validate(createSocialPostSchema),
  controller.create
);
// a planned entry becoming a post: the text comes from the plan; a picture or video comes from the entry, the person's own upload, or an existing creative/carousel/video
router.post('/:organizationId/social-posts/from-calendar/:calendarEntryId', requireFeature('social_scheduler'),
  uploadRateLimiter,
  uploadSocialMedia('media'),
  validate(fromCaptionSchema),
  controller.createFromCalendar
);
// a caption becoming a post may carry the person's own media (or an existing creative/carousel/video); with neither it is text-only, as before
router.post('/:organizationId/social-posts/from-caption/:captionId', requireFeature('social_scheduler'),
  uploadRateLimiter,
  uploadSocialMedia('media'),
  validate(fromCaptionSchema),
  controller.createFromCaption
);

// a finished picture, carousel or video posted to chosen accounts now or at a time: makes, approves and (when no time is given) publishes in one request
router.post('/:organizationId/social-posts/publish-source', requireFeature('social_scheduler'), validate(publishSourceSchema), controller.publishSource);

router.patch('/:organizationId/social-posts/:postId', requireFeature('social_scheduler'),
  uploadRateLimiter,
  uploadSocialMedia('media'),
  validate(updateSocialPostSchema),
  controller.update
);
router.patch('/:organizationId/social-posts/:postId/approve', requireFeature('social_scheduler'), controller.approve);
router.patch('/:organizationId/social-posts/:postId/reject', requireFeature('social_scheduler'), controller.reject);
router.post('/:organizationId/social-posts/:postId/publish-now', requireFeature('social_scheduler'), controller.publishNow);
router.post('/:organizationId/social-posts/:postId/resolve-publish', requireFeature('social_scheduler'), validate(resolvePublishSchema), controller.resolvePublish);
router.delete('/:organizationId/social-posts/:postId', requireFeature('social_scheduler'), controller.remove);

module.exports = router;
