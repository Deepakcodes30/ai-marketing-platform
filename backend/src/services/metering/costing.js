// What one recorded AI call cost us. Prices come from the versions published in the Admin panel (the one in force when the call was made); a model with
// no published price falls back to the server's rate file. The result is saved on the call with the version used, so a later price change does not
// rewrite it. A cost that cannot be worked out stays empty with the reason: it is never guessed and never stored as zero.
const m = require('../../models');
const rateCard = require('./rateCard');

const inForce = (versions, at) => versions.reduce((best, v) => (v.effectiveFrom <= at && (!best || v.effectiveFrom > best.effectiveFrom || (+v.effectiveFrom === +best.effectiveFrom && v.id > best.id)) ? v : best), null);

// Every published price and exchange rate that has not been withdrawn. These tables hold a handful of rows.
const book = async (options = {}) => {
  const events = await m.PriceVersionEvent.findAll({ where: { kind: ['rate', 'fx'], event: 'cancelled' }, ...options });
  const withdrawn = (kind) => new Set(events.filter((e) => e.kind === kind).map((e) => e.versionId));
  const [goneRates, goneFx] = [withdrawn('rate'), withdrawn('fx')];
  const rates = (await m.ProviderRateVersion.findAll(options)).filter((v) => !goneRates.has(v.id));
  const fx = (await m.FxRateVersion.findAll(options)).filter((v) => !goneFx.has(v.id));

  const published = (provider, model, at) => (model ? inForce(rates.filter((v) => v.provider === provider && v.model === model), at) : null);
  // the model the provider says it used comes first, then the one that was asked for
  const ratesFor = (call, at) => {
    for (const model of [call.servedModel, call.model]) {
      const v = published(call.provider, model, at);
      if (v) return { rates: v.rates, currency: v.currency, versionId: v.id };
    }
    for (const model of [call.servedModel, call.model]) {
      const file = model ? rateCard.rateFor(call.provider, model, at) : null;
      if (file) return { rates: file, currency: rateCard.load().currency || 'USD', versionId: null };
    }
    return null;
  };
  // rupees per one unit of `currency` on that date
  const fxFor = (currency, at) => {
    if (currency === 'INR') return { rate: 1, versionId: null };
    const v = inForce(fx.filter((x) => x.base === currency && x.quote === 'INR'), at);
    return v ? { rate: Number(v.rate), versionId: v.id } : null;
  };

  // call (a usage row) -> the cost columns
  const costOf = (call, at) => {
    const empty = { costMicros: null, costCurrency: null, costInrMicros: null, rateVersionId: null, fxVersionId: null };
    const found = ratesFor(call, at);
    const priced = rateCard.priceUnder(found && found.rates, call);
    if (priced.state === 'failed_no_usage') return { ...empty, costState: 'charge_unknown' };
    if (priced.state !== 'priced') return { ...empty, costState: priced.state };
    const base = { ...empty, costMicros: priced.micros, costCurrency: found.currency, rateVersionId: found.versionId };
    const exchange = fxFor(found.currency, at);
    if (!exchange) return { ...base, costState: 'no_fx' };
    const inr = (BigInt(priced.micros) * BigInt(Math.round(exchange.rate * 1e6)) + 500000n) / 1000000n;
    return { ...base, costInrMicros: Number(inr), fxVersionId: exchange.versionId, costState: 'priced' };
  };

  return { costOf, ratesFor, fxFor, rates, fx };
};

module.exports = { book, inForce };
