// Retention for ai_usage_events (numbers only, no content). By default NOTHING is deleted: the cost report and the credit-price decision need history. An operator who wants a limit runs
// scripts/purge-ai-usage.js; it is a dry run unless --apply is given, deletes in small batches (so it never locks the table for long) and never touches billing, payment or ledger data.
// Payment, invoice, credit-note and credit-ledger rows are NOT covered here on purpose: Indian GST record-keeping rules apply to them (retention is a decision for the accountant).
const { Op } = require('sequelize');
const MIN_DAYS = 30;

const purge = async ({ days, apply = false, batch = 5000, now = new Date(), maxBatches = 10000 } = {}) => {
  const { AiUsageEvent } = require('../../models');
  if (!Number.isInteger(days) || days < MIN_DAYS) throw new Error(`days must be a whole number of at least ${MIN_DAYS} (a shorter window would remove data the cost report still needs)`);
  const cutoff = new Date(now.getTime() - days * 86400000);
  const where = { createdAt: { [Op.lt]: cutoff } };
  const eligible = await AiUsageEvent.count({ where });
  if (!apply) return { applied: false, cutoff, eligible, deleted: 0 };
  let deleted = 0;
  for (let i = 0; i < maxBatches; i += 1) {
    const ids = (await AiUsageEvent.findAll({ where, attributes: ['id'], order: [['createdAt', 'ASC'], ['id', 'ASC']], limit: batch })).map((r) => r.id);
    if (!ids.length) break;
    deleted += await AiUsageEvent.destroy({ where: { id: ids } });
  }
  return { applied: true, cutoff, eligible, deleted };
};

module.exports = { purge, MIN_DAYS };
