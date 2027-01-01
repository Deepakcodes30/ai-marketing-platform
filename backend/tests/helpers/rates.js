// Provider prices for the tests, written as the panel keeps them: dated versions in the database. { 'provider/model': { inputPerMTok, ... } } applies from the
// beginning; { versions: [{ effectiveFrom, source, ...prices }] } from each date.
const { sequelize, ProviderRateVersion } = require('../../src/models');
const costing = require('../../src/services/metering/costing');
const rateCard = require('../../src/services/metering/rateCard');

const rowsOf = (models, currency) => Object.entries(models).flatMap(([key, entry]) => (entry.versions || [entry]).map(({ effectiveFrom = '2000-01-01', source = 'test', ...rates }) => ({
  provider: key.slice(0, key.indexOf('/')), model: key.slice(key.indexOf('/') + 1), rates, currency, sourceRef: source, effectiveFrom: new Date(`${effectiveFrom}T00:00:00Z`), source: 'admin',
})));
const writeRates = async (models, currency = 'USD') => {
  await sequelize.query('DELETE FROM provider_rate_versions');
  await sequelize.query("DELETE FROM price_version_events WHERE kind = 'rate'");
  await ProviderRateVersion.bulkCreate(rowsOf(models, currency));
};
// the same prices without a database, for the arithmetic tests
const card = (models) => {
  const book = costing.bookOf({ rates: rowsOf(models, 'USD').map((r, i) => ({ id: i + 1, ...r })), fx: [] });
  const ratesAt = (call, at = new Date()) => book.ratesFor(call, at)?.rates || null;
  return { costMicros: (call, at) => rateCard.costOfUnits(ratesAt(call, at), call), priceCall: (call, at) => rateCard.priceUnder(ratesAt(call, at), call) };
};
module.exports = { writeRates, card };
