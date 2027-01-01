const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const credits = require('../services/credit.service');
const { assertMembership } = require('../services/organizationAccess.service');

// Any member may see the balance and what was spent; nobody else may, and a business never sees another's.
const balance = catchAsync(async (req, res) => {
  await assertMembership(req.params.organizationId, req.user.id);
  return success(res, await credits.balance(Number(req.params.organizationId)));
});

const transactions = catchAsync(async (req, res) => {
  await assertMembership(req.params.organizationId, req.user.id);
  const beforeId = Number(req.query.before);
  const items = await credits.history(Number(req.params.organizationId), { limit: Number(req.query.limit) || 50, beforeId: Number.isInteger(beforeId) && beforeId > 0 ? beforeId : null });
  return success(res, { transactions: items }, { nextBefore: items.length ? items[items.length - 1].id : null });
});

const prices = catchAsync(async (req, res) => {
  await assertMembership(req.params.organizationId, req.user.id);
  return success(res, { prices: await credits.prices(Number(req.params.organizationId)) });
});

module.exports = { balance, transactions, prices };
