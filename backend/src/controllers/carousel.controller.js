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

const remove = catchAsync(async (req, res) => {
  await carouselGeneration.deleteCarousel(req.params.organizationId, req.user.id, req.params.carouselId);
  return success(res, { message: 'Carousel deleted.' });
});

module.exports = { list, generate, remove };
