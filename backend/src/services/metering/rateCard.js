// The arithmetic that turns recorded units into money. The prices themselves are published in the Admin panel (see costing.js); nothing here reads or keeps one.
//
// Money is whole MICRO-units of the price's currency (1 dollar = 1,000,000), worked out with integer (BigInt) arithmetic, so there is no floating-point drift however large the
// usage or however many decimals a price has (up to 9; more than that is an invalid rate, which makes the cost unknown rather than wrong).
// A price that is missing or invalid makes the cost UNKNOWN (null). It is never guessed, and never silently zero.
//
// Units: inputPerMTok / outputPerMTok / cachedInputPerMTok are per million tokens; perImage and perVideo are each; perMillionCharacters is per million characters of speech.
// An image model that has both a token price and a per-image price: tokens win when the provider reported them (unless imageBilling is "per_image"), so an image is never charged twice.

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

// Which units a kind of call is expected to report. A successful call that reports none of them has an UNKNOWN cost, not a zero one.
const EXPECTED = { text: ['inputTokens', 'outputTokens'], image: ['inputTokens', 'outputTokens', 'images'], video: ['videos'], speech: ['characters'] };
const reported = (call) => (EXPECTED[call.kind] || EXPECTED.text).some((u) => call[u] !== null && call[u] !== undefined);

// One recorded provider call -> { micros, state }
//   state 'priced'            cost is exact for the reported usage
//   state 'unreported'        the call succeeded but the provider reported no usage: cost unknown
//   state 'no_price'          usage is known but a needed price is missing/invalid/not yet in force: cost unknown
//   state 'failed_no_usage'   the call failed and reported no usage; providers generally do not bill these, so it is counted as 0 but disclosed
const priceUnder = (rates, call) => {
  const isError = call.status === 'error';
  if (!reported(call)) return isError ? { micros: 0, state: 'failed_no_usage' } : { micros: null, state: 'unreported' };
  const micros = costOfUnits(rates, call);
  return micros === null ? { micros: null, state: 'no_price' } : { micros, state: 'priced' };
};
module.exports = { costOfUnits, priceUnder, nano };
