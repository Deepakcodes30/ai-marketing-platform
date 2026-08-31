const express = require('express');
const controller = require('../controllers/socialPost.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { uploadSocialMedia } = require('../middlewares/upload.middleware');
const { createSocialPostSchema, updateSocialPostSchema } = require('../validators/socialPost.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/social-posts', controller.list);
router.post(
  '/:organizationId/social-posts',
  uploadSocialMedia('media'),
  validate(createSocialPostSchema),
  controller.create
);
router.post('/:organizationId/social-posts/from-calendar/:calendarEntryId', controller.createFromCalendar);
router.post('/:organizationId/social-posts/from-caption/:captionId', controller.createFromCaption);

router.patch(
  '/:organizationId/social-posts/:postId',
  uploadSocialMedia('media'),
  validate(updateSocialPostSchema),
  controller.update
);
router.patch('/:organizationId/social-posts/:postId/approve', controller.approve);
router.patch('/:organizationId/social-posts/:postId/reject', controller.reject);
router.post('/:organizationId/social-posts/:postId/publish-now', controller.publishNow);
router.delete('/:organizationId/social-posts/:postId', controller.remove);

module.exports = router;
