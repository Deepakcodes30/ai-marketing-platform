// Turns recorded units into money, using a price list kept in a JSON file (config/aiRateCard.json, or the file AI_RATE_CARD_PATH names).
// Money is kept as whole micro-dollars (1 dollar = 1,000,000) so sums never drift. If a price the call needs is missing, the cost is unknown (null) - it is never guessed.
const fs = require('fs');
const path = require('path');
const env = require('../../config/env');

let cached = null;
const load = () => {
  if (cached) return cached;
  const file = env.metering.rateCardPath || path.join(__dirname, '..', '..', 'config', 'aiRateCard.json');
  try {
    cached = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    console.error(JSON.stringify({ event: 'ai_rate_card_unreadable', errorType: err && err.name }));
    cached = { currency: 'USD', models: {} };
  }
  return cached;
};
const reset = () => { cached = null; };

const rateFor = (provider, model) => (load().models || {})[`${provider}/${model}`] || null;
const money = (n) => (typeof n === 'number' && Number.isFinite(n) ? n : null);

// micro-dollars for one recorded call, or null when a needed price is missing
const costMicros = ({ provider, model, inputTokens, outputTokens, cachedTokens, images, videos, characters }) => {
  const r = rateFor(provider, model);
  if (!r) return null;
  let total = 0;
  const part = (units, price, perMillion) => {
    if (!units) return true; // nothing used, nothing to price
    const p = money(price);
    if (p === null) return false;
    total += perMillion ? units * p : units * p * 1e6; // $/million tokens x tokens = micro-dollars; $ each x count x 1e6 = micro-dollars
    return true;
  };
  const cached = cachedTokens || 0;
  const freshInput = Math.max(0, (inputTokens || 0) - cached);
  const ok = part(freshInput, r.inputPerMTok, true)
    && part(cached, money(r.cachedInputPerMTok) === null ? r.inputPerMTok : r.cachedInputPerMTok, true)
    && part(outputTokens, r.outputPerMTok, true)
    && part(images, r.perImage, false)
    && part(videos, r.perVideo, false)
    && part(characters, r.perMillionCharacters, true);
  return ok ? Math.round(total) : null;
};

module.exports = { costMicros, rateFor, load, reset };
