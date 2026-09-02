const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const adCopyService = require('../services/adCopy.service');
const { generateAdCopy, generateVariantSet } = require('../services/adCopyGeneration.service');

const create = catchAsync(async (req, res) => {
  const adCopy = await adCopyService.createAdCopy(req.params.organizationId, req.user.id, req.body);
  return success(res, { adCopy }, null, 201);
});

const list = catchAsync(async (req, res) => {
  const adCopies = await adCopyService.listAdCopies(req.params.organizationId, req.user.id);
  return success(res, { adCopies });
});

const update = catchAsync(async (req, res) => {
  const adCopy = await adCopyService.updateAdCopy(
    req.params.organizationId,
    req.user.id,
    req.params.adCopyId,
    req.body
  );
  return success(res, { adCopy });
});

const remove = catchAsync(async (req, res) => {
  await adCopyService.deleteAdCopy(req.params.organizationId, req.user.id, req.params.adCopyId);
  return success(res, { message: 'Ad copy deleted.' });
});

const generate = catchAsync(async (req, res) => {
  const variations = await generateAdCopy(req.params.organizationId, req.user.id, req.body);
  return success(res, { variations });
});

const bulkCreate = catchAsync(async (req, res) => {
  const created = [];
  for (const c of req.body.adCopies) {
    const adCopy = await adCopyService.createAdCopy(req.params.organizationId, req.user.id, {
      ...c,
      source: 'ai_generated',
    });
    created.push(adCopy);
  }
  return success(res, { adCopies: created }, null, 201);
});

const generateVariants = catchAsync(async (req, res) => {
  const adCopies = await generateVariantSet(req.params.organizationId, req.user.id, req.body);
  return success(res, { adCopies }, null, 201);
});

module.exports = { create, list, update, remove, generate, bulkCreate, generateVariants };
