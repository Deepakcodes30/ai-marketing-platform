const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const service = require('../services/qualityJudge');

const judge = catchAsync(async (req, res) => {
  const { evaluation, sheet } = await service.judgeDraft(req.params.organizationId, req.user.id, req.body);
  return success(res, { evaluation, sheet }, null, 201);
});
const list = catchAsync(async (req, res) => {
  const evaluations = await service.list(req.params.organizationId, req.user.id, req.query);
  return success(res, { evaluations });
});
const rubric = catchAsync(async (req, res) => success(res, await service.rubric(req.params.organizationId, req.user.id)));

module.exports = { judge, list, rubric };
