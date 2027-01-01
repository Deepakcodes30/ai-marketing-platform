// A check that runs beside charging (PRICING_SHADOW=true): records where the recorded versions would answer differently from what is charged. Never
// changes a charge and never fails a request.
const m = require('../../models');
const resolver = require('./resolver');

const observe = async (organizationId, actionKey) => {
  try {
    const now = new Date();
    const live = await m.CreditAction.findOne({ where: { actionKey } });
    if (!live) return;
    const charged = (await require('../credit.service').priceFor(organizationId, actionKey)) ?? 0; // what billing charges
    const next = await resolver.actionPrice(actionKey, { organizationId, at: now }); // what the recorded versions say
    if (next && next.credits === charged) return;
    await m.PricingShadowDiff.create({
      organizationId, actionKey, currentCredits: charged, resolvedCredits: next ? next.credits : -1,
      explanation: !next ? 'missing_version' : 'version_out_of_date', // both sides apply paid-term protection
    });
  } catch (err) {
    console.error('[pricing-shadow]', err.message);
  }
};
module.exports = { observe };
