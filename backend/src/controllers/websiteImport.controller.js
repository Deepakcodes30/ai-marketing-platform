const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const websiteImportService = require('../services/websiteImport.service');
const normalizeWebsite = require('../utils/normalizeWebsite.util');

const create = catchAsync(async (req, res) => {
  const url = normalizeWebsite(req.body.websiteUrl);
  const websiteImport = await websiteImportService.importFromWebsite(
    req.params.organizationId,
    req.user.id,
    url
  );
  return success(res, { websiteImport }, null, 201);
});

const list = catchAsync(async (req, res) => {
  const imports = await websiteImportService.listImports(req.params.organizationId, req.user.id);
  return success(res, { imports });
});

const getOne = catchAsync(async (req, res) => {
  const websiteImport = await websiteImportService.getImport(
    req.params.organizationId,
    req.user.id,
    req.params.importId
  );
  return success(res, { websiteImport });
});

const applyToBrandProfile = catchAsync(async (req, res) => {
  const brandProfile = await websiteImportService.applyToBrandProfile(
    req.params.organizationId,
    req.user.id,
    req.params.importId,
    req.body.fields
  );
  return success(res, { brandProfile });
});

module.exports = { create, list, getOne, applyToBrandProfile };
