const express = require('express');
const controller = require('../controllers/carousel.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const { oneAtATime } = require('../middlewares/oneAtATime.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { uploadMultiple } = require('../middlewares/upload.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { generateCarouselSchema, regenerateSlideSchema } = require('../validators/carousel.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/carousels', requireFeature('carousel_generator'), controller.list);
router.post('/:organizationId/carousels/generate', requireFeature('carousel_generator'),
  aiRateLimiter,
  uploadMultiple('referenceImages', 3), // optional: the person's own photos (a plain JSON request passes straight through)
  validate(generateCarouselSchema),
  controller.verifyStoryboard, // must stay ahead of creditGate
  // a carousel that comes back "failed" is not charged for
  creditGate('carousel_generate', { failedWhen: (b) => !!(b && b.data && b.data.carousel && b.data.carousel.status === 'failed') }), controller.generate
);
// planning only (text calls, no pictures): free, rate limited
router.post('/:organizationId/carousels/storyboard', requireFeature('carousel_generator'), aiRateLimiter, uploadMultiple('referenceImages', 3), validate(generateCarouselSchema), oneAtATime, controller.preview);
// one slide, free and capped per slide
router.post('/:organizationId/carousels/:carouselId/slides/:slideKey/regenerate', requireFeature('carousel_generator'), aiRateLimiter, validate(regenerateSlideSchema), oneAtATime, controller.regenerateSlide);
router.delete('/:organizationId/carousels/:carouselId', requireFeature('carousel_generator'), controller.remove);

module.exports = router;
