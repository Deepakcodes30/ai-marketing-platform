const express = require('express');
const controller = require('../controllers/carousel.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { generateCarouselSchema } = require('../validators/carousel.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/carousels', controller.list);
router.post(
  '/:organizationId/carousels/generate',
  aiRateLimiter,
  validate(generateCarouselSchema),
  controller.generate
);
router.delete('/:organizationId/carousels/:carouselId', controller.remove);

module.exports = router;
