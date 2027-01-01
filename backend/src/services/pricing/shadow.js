// Runs beside the current charging and records where the new resolver would answer differently. Never changes a charge and never fails a request.
const m = require('../../models');
const resolver = require('./resolver');

const observe = async (organizationId, actionKey) => {
  try {
    const now = new Date();
    const live = await m.CreditAction.findOne({ where: { actionKey } });
    if (!live) return;
    const next = await resolver.actionPrice(actionKey, { organizationId, at: now });
    if (next && next.credits === live.credits) return;
    await m.PricingShadowDiff.create({
      organizationId, actionKey, currentCredits: live.credits, resolvedCredits: next ? next.credits : -1,
      explanation: !next ? 'missing_version' : next.source === 'term' ? 'prepaid_protection' : 'version_out_of_date',
    });
  } catch (err) {
    console.error('[pricing-shadow]', err.message);
  }
};
module.exports = { observe };
