const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const creativeTestingService = require('../services/creativeTesting.service');

const generateMatrix = catchAsync(async (req, res) => {
  const result = await creativeTestingService.generateTestMatrix(req.params.organizationId, req.user.id, req.body);
  return success(res, result);
});

const addSelected = catchAsync(async (req, res) => {
  const ads = await creativeTestingService.addSelectedVariations(req.params.organizationId, req.user.id, req.body);
  return success(res, { ads }, null, 201);
});

module.exports = { generateMatrix, addSelected };
