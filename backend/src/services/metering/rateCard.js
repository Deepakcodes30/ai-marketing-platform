// Turns recorded units into money, using a price list kept in a JSON file (config/aiRateCard.json, or the file AI_RATE_CARD_PATH names).
//
// Money is whole MICRO-DOLLARS (1 dollar = 1,000,000), and every call is priced with integer (BigInt) arithmetic, so there is no floating-point drift however large the usage
// or however many decimals a price has (prices may have up to 9 decimal places; more than that is rejected as an invalid rate, which makes the cost unknown rather than wrong).
// A price that is missing, invalid or not yet in force makes the cost UNKNOWN (null). It is never guessed, and never silently zero.
//
// A model entry is either a single set of prices:   "provider/model": { "inputPerMTok": 3, "outputPerMTok": 15, ... }
// or dated versions, so that history is priced with the rates that applied THEN:
//   "provider/model": { "versions": [ { "effectiveFrom": "2026-01-01", "source": "https://... (official price page)", "inputPerMTok": 3, ... }, { "effectiveFrom": "2026-07-01", ... } ] }
// The version used for a call is the latest one whose effectiveFrom is on or before the call's date (UTC). Before the first version, the cost is unknown.
// A rate without `source` and `effectiveFrom` still works but is reported as UNVERIFIED.
//
// Units: inputPerMTok / outputPerMTok / cachedInputPerMTok are dollars per million tokens; perImage and perVideo are dollars each; perMillionCharacters is dollars per
// million characters of speech. Image models that are billed by tokens: leave perImage null (or set imageBilling: "tokens"); if both exist, tokens win when the provider
// reported them, so an image is never charged twice (once as tokens and once as an image).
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

const day = (d) => (d instanceof Date ? d : new Date(d || Date.now())).toISOString().slice(0, 10);

// the set of prices in force for a model on a date, or null
const rateFor = (provider, model, at) => {
  const entry = (load().models || {})[`${provider}/${model}`];
  if (!entry) return null;
  if (!Array.isArray(entry.versions)) return entry;
  const on = day(at);
  let best = null;
  for (const v of entry.versions) if (v && typeof v.effectiveFrom === 'string' && v.effectiveFrom <= on && (!best || v.effectiveFrom > best.effectiveFrom)) best = v;
  return best;
};

// price -> integer "nano" (1e-9 dollar) units, or null when absent/invalid; undefined means "not applicable here"
const SCALE = 1_000_000_000n;
const nano = (price) => {
  if (price === null || price === undefined) return null;
  if (typeof price !== 'number' || !Number.isFinite(price) || price < 0) return null;
  const s = price.toFixed(9);
  if (Math.abs(Number(s) - price) > 1e-12) return null; // more than 9 decimals: not representable exactly
  const [i, f] = s.split('.');
  return BigInt(i) * SCALE + BigInt(f);
};
const units = (n) => (Number.isFinite(n) && n > 0 ? BigInt(Math.round(n)) : 0n);
const roundDiv = (num, den) => (num + den / 2n) / den; // half up, non-negative only

// micro-dollars for `n` units at a nano price. perMillion: dollars per million units -> micro-dollars per unit = the price. each: dollars per unit x 1e6.
const priceUnits = (n, nanoPrice, perMillion) => (perMillion ? roundDiv(units(n) * nanoPrice, SCALE) : roundDiv(units(n) * nanoPrice * 1_000_000n, SCALE));

// The pure arithmetic: micro-dollars for the given units under a rate, or null when a needed price is missing. A call that used nothing costs 0 here;
// whether "nothing" means "free" or "not reported" is decided by priceCall.
const costOfUnits = (r, { kind, inputTokens, outputTokens, cachedTokens, images, videos, characters }) => {
  if (!r) return null;
  let total = 0n;
  const part = (n, price, perMillion) => {
    if (!units(n)) return true; // nothing used, nothing to price
    const p = nano(price);
    if (p === null) return false;
    total += priceUnits(n, p, perMillion);
    return true;
  };
  const cached = Math.min(cachedTokens || 0, inputTokens || 0) || 0;
  const freshInput = Math.max(0, (inputTokens || 0) - cached);
  const tokenBilledImage = (kind === 'image' || r.imageBilling === 'tokens') && r.imageBilling !== 'per_image' && units(outputTokens) > 0 && nano(r.outputPerMTok) !== null;
  const ok = part(freshInput, r.inputPerMTok, true)
    && part(cached, nano(r.cachedInputPerMTok) === null ? r.inputPerMTok : r.cachedInputPerMTok, true)
    && part(outputTokens, r.outputPerMTok, true)
    && (tokenBilledImage ? true : part(images, r.perImage, false))
    && part(videos, r.perVideo, false)
    && part(characters, r.perMillionCharacters, true);
  return ok ? Number(total) : null;
};

// Back-compatible helper: units in, micro-dollars (or null) out, using the rate in force now (or at `at`).
const costMicros = (call, at) => costOfUnits(rateFor(call.provider, call.model, at), call);

// Which units a kind of call is expected to report. A successful call that reports none of them has an UNKNOWN cost, not a zero one.
const EXPECTED = { text: ['inputTokens', 'outputTokens'], image: ['inputTokens', 'outputTokens', 'images'], video: ['videos'], speech: ['characters'] };
const reported = (call) => (EXPECTED[call.kind] || EXPECTED.text).some((u) => call[u] !== null && call[u] !== undefined);

// One recorded provider call -> { micros, state }
//   state 'priced'            cost is exact for the reported usage
//   state 'unreported'        the call succeeded but the provider reported no usage: cost unknown
//   state 'no_price'          usage is known but a needed price is missing/invalid/not yet in force: cost unknown
//   state 'failed_no_usage'   the call failed and reported no usage; providers generally do not bill these, so it is counted as 0 but disclosed
// the same, with the set of prices already chosen (see costing.js, which takes them from the Admin panel first)
const priceUnder = (rates, call) => {
  const isError = call.status === 'error';
  if (!reported(call)) return isError ? { micros: 0, state: 'failed_no_usage' } : { micros: null, state: 'unreported' };
  const micros = costOfUnits(rates, call);
  return micros === null ? { micros: null, state: 'no_price' } : { micros, state: 'priced' };
};
const priceCall = (call, at) => priceUnder(rateFor(call.provider, call.model, at), call);

// Every configured rate with its provenance, so a report can show where each number came from and what is unverified.
const describe = () => {
  const out = [];
  for (const [key, entry] of Object.entries(load().models || {})) {
    const versions = Array.isArray(entry.versions) ? entry.versions : [entry];
    for (const v of versions) {
      const fields = ['inputPerMTok', 'outputPerMTok', 'cachedInputPerMTok', 'perImage', 'perVideo', 'perMillionCharacters'];
      const set = fields.filter((f) => nano(v[f]) !== null);
      out.push({ model: key, effectiveFrom: v.effectiveFrom || null, source: v.source || null, pricesSet: set, verified: set.length === 0 ? null : !!(v.source && v.effectiveFrom) });
    }
  }
  return out;
};

module.exports = { costMicros, costOfUnits, priceCall, priceUnder, nano, describe, rateFor, load, reset };
