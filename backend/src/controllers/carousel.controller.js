const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const carouselGeneration = require('../services/carouselGeneration.service');

const list = catchAsync(async (req, res) => {
  const carousels = await carouselGeneration.listCarousels(req.params.organizationId, req.user.id);
  return success(res, { carousels });
});

const generate = catchAsync(async (req, res) => {
  const carousel = await carouselGeneration.generateCarousel(req.params.organizationId, req.user.id, req.body, req.files);
  return success(res, { carousel }, null, 201);
});

// a middleware: a storyboard that does not verify is refused before anything is charged
const verifyStoryboard = catchAsync(async (req, res, next) => {
  await carouselGeneration.verifyStoryboardRequest(req.params.organizationId, req.user.id, req.body, req.files);
  next();
});

const preview = catchAsync(async (req, res) => success(res, await carouselGeneration.previewStoryboard(req.params.organizationId, req.user.id, req.body, req.files)));

const regenerateSlide = catchAsync(async (req, res) => success(res, {
  carousel: await carouselGeneration.regenerateSlide(req.params.organizationId, req.user.id, req.params.carouselId, req.params.slideKey, req.body.instruction || ''),
}));

const remove = catchAsync(async (req, res) => {
  await carouselGeneration.deleteCarousel(req.params.organizationId, req.user.id, req.params.carouselId);
  return success(res, { message: 'Carousel deleted.' });
});

module.exports = { list, generate, verifyStoryboard, preview, regenerateSlide, remove };
