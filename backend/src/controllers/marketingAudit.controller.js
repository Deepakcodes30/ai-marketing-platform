const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const marketingAuditService = require('../services/marketingAudit.service');

const generate = catchAsync(async (req, res) => {
  const audit = await marketingAuditService.generateAudit(req.params.organizationId, req.user.id);
  return success(res, { audit }, null, 201);
});

const list = catchAsync(async (req, res) => {
  const audits = await marketingAuditService.listAudits(req.params.organizationId, req.user.id);
  return success(res, { audits });
});

module.exports = { generate, list };
