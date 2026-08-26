const catchAsync = require('../utils/catchAsync.util');
const { success, failure } = require('../utils/apiResponse.util');
const brandProfileService = require('../services/brandProfile.service');
const { TONE_OF_VOICE_OPTIONS, VISUAL_STYLE_OPTIONS } = require('../validators/brandProfile.validator');

const getOptions = catchAsync(async (req, res) => {
  return success(res, {
    toneOfVoice: TONE_OF_VOICE_OPTIONS,
    visualStyles: VISUAL_STYLE_OPTIONS,
  });
});

const get = catchAsync(async (req, res) => {
  const brandProfile = await brandProfileService.getBrandProfile(req.params.organizationId, req.user.id);
  return success(res, { brandProfile });
});

const upsert = catchAsync(async (req, res) => {
  const brandProfile = await brandProfileService.upsertBrandProfile(
    req.params.organizationId,
    req.user.id,
    req.body
  );
  return success(res, { brandProfile });
});

const uploadLogo = catchAsync(async (req, res) => {
  if (!req.file) {
    return failure(res, 'No file uploaded.', 400, 'VALIDATION_ERROR');
  }

  const brandProfile = await brandProfileService.updateLogo(
    req.params.organizationId,
    req.user.id,
    req.file
  );
  return success(res, { brandProfile });
});

module.exports = { get, upsert, uploadLogo, getOptions };
