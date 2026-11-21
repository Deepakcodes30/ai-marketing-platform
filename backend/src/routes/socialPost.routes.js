const express = require('express');
const controller = require('../controllers/socialPost.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { uploadRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { uploadSocialMedia } = require('../middlewares/upload.middleware');
const { createSocialPostSchema, updateSocialPostSchema } = require('../validators/socialPost.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/social-posts', requireFeature('social_scheduler'), controller.list);
router.post('/:organizationId/social-posts', requireFeature('social_scheduler'),
  uploadRateLimiter,
  uploadSocialMedia('media'),
  validate(createSocialPostSchema),
  controller.create
);
router.post('/:organizationId/social-posts/from-calendar/:calendarEntryId', requireFeature('social_scheduler'), controller.createFromCalendar);
router.post('/:organizationId/social-posts/from-caption/:captionId', requireFeature('social_scheduler'), controller.createFromCaption);

router.patch('/:organizationId/social-posts/:postId', requireFeature('social_scheduler'),
  uploadRateLimiter,
  uploadSocialMedia('media'),
  validate(updateSocialPostSchema),
  controller.update
);
router.patch('/:organizationId/social-posts/:postId/approve', requireFeature('social_scheduler'), controller.approve);
router.patch('/:organizationId/social-posts/:postId/reject', requireFeature('social_scheduler'), controller.reject);
router.post('/:organizationId/social-posts/:postId/publish-now', requireFeature('social_scheduler'), controller.publishNow);
router.delete('/:organizationId/social-posts/:postId', requireFeature('social_scheduler'), controller.remove);

module.exports = router;
