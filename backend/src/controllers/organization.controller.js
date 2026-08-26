const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const organizationService = require('../services/organization.service');
const {
  INDUSTRIES,
  BUSINESS_TYPES,
  BUSINESS_STAGES,
  CURRENCIES,
  COUNTRIES,
} = require('../validators/organization.validator');

const getOptions = catchAsync(async (req, res) => {
  return success(res, {
    industries: INDUSTRIES,
    businessTypes: BUSINESS_TYPES,
    businessStages: BUSINESS_STAGES,
    currencies: CURRENCIES,
    countries: COUNTRIES,
  });
});

const create = catchAsync(async (req, res) => {
  const organization = await organizationService.createOrganization(req.user.id, req.body);
  return success(res, { organization }, null, 201);
});

const list = catchAsync(async (req, res) => {
  const organizations = await organizationService.listUserOrganizations(req.user.id);
  return success(res, { organizations });
});

const getOne = catchAsync(async (req, res) => {
  const organization = await organizationService.getOrganizationForUser(
    req.params.organizationId,
    req.user.id
  );
  return success(res, { organization });
});

const update = catchAsync(async (req, res) => {
  const organization = await organizationService.updateOrganization(
    req.params.organizationId,
    req.user.id,
    req.body
  );
  return success(res, { organization });
});

module.exports = { create, list, getOne, update, getOptions };
