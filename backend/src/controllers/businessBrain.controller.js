const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const businessBrainService = require('../services/businessBrain.service');
const businessBrainQAService = require('../services/businessBrainQA.service');

const getContext = catchAsync(async (req, res) => {
  const context = await businessBrainService.getContext(req.params.organizationId, req.user.id);
  return success(res, { context });
});

const getAnswers = catchAsync(async (req, res) => {
  const answers = await businessBrainQAService.getStandardAnswers(req.params.organizationId, req.user.id);
  return success(res, { answers });
});

const generateStandardAnswer = catchAsync(async (req, res) => {
  const answer = await businessBrainQAService.generateStandardAnswer(
    req.params.organizationId,
    req.user.id,
    req.params.questionKey
  );
  return success(res, { answer });
});

const ask = catchAsync(async (req, res) => {
  const answer = await businessBrainQAService.askCustomQuestion(
    req.params.organizationId,
    req.user.id,
    req.body.question
  );
  return success(res, { answer });
});

module.exports = { getContext, getAnswers, generateStandardAnswer, ask };
