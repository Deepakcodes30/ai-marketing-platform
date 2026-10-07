const AppError = require('../errors/AppError');

// Splits money by percentage with NO arithmetic drift. Everything is done in whole units (cents / hundredths of a percent) and the
// leftover units are handed out by the largest-remainder method, so:
//   - the percentages always add up to exactly 100.00
//   - the amounts always add up to exactly the total, to the cent
// The AI only ever proposes relative weights; it never produces a money amount, so it cannot exceed or change the person's budget.

const BUDGET_TYPES = ['DAILY', 'LIFETIME'];
const PERCENT_UNITS = 10000; // 100.00% in hundredths of a percent

// Splits `total` whole units across `weights` in proportion, exactly. Returns an integer per weight, summing to `total`.
const splitUnits = (total, weights) => {
  const sum = weights.reduce((a, b) => a + b, 0);
  const exact = weights.map((w) => (total * w) / sum);
  const floors = exact.map(Math.floor);
  let leftover = total - floors.reduce((a, b) => a + b, 0);
  const order = exact
    .map((v, i) => ({ i, frac: v - floors[i] }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i); // ties go to the earlier ad set, deterministically
  for (const { i } of order) { if (leftover <= 0) break; floors[i] += 1; leftover -= 1; }
  return floors;
};

// Turns whatever the AI (or a person) gave into valid weights: every one must be a positive finite number. Returns null if any is not.
const cleanWeights = (raw) => {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const weights = raw.map((v) => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v));
  return weights.every((w) => typeof w === 'number' && Number.isFinite(w) && w > 0) ? weights : null;
};

// percents: weights in any scale (60/40, 3/2, 0.6/0.4). Returns { percents: [60, 40] (2dp, sum exactly 100), amounts: [18000, 12000] (2dp, sum exactly total), usedEqualSplit }.
// Unusable weights fall back to an equal split rather than guessing.
const allocateBudget = ({ total, percents }) => {
  const count = Array.isArray(percents) ? percents.length : 0;
  if (count === 0) throw new AppError('A campaign needs at least one ad set to share its budget.', 400, 'VALIDATION_ERROR');
  const totalMinor = Math.round(Number(total) * 100);
  if (!Number.isFinite(totalMinor) || totalMinor <= 0) throw new AppError('The budget amount must be greater than zero.', 400, 'VALIDATION_ERROR');
  let weights = cleanWeights(percents);
  const usedEqualSplit = !weights;
  if (!weights) weights = new Array(count).fill(1);
  const percentUnits = splitUnits(PERCENT_UNITS, weights);
  // Amounts are derived from the ROUNDED percentages, so what is displayed (percent and money) always agrees.
  const amountMinor = splitUnits(totalMinor, percentUnits.map((u) => (u > 0 ? u : 1e-9)));
  return { percents: percentUnits.map((u) => u / 100), amounts: amountMinor.map((m) => m / 100), usedEqualSplit };
};

// Re-weights one ad set to `newPercent` and shrinks or grows the others in proportion so the total stays 100.
const rebalance = ({ percents, index, newPercent }) => {
  const p = Number(newPercent);
  if (!Number.isFinite(p) || p <= 0 || p > 100) throw new AppError('A share must be more than 0% and at most 100%.', 400, 'VALIDATION_ERROR');
  if (percents.length === 1) {
    if (p !== 100) throw new AppError('A campaign with one ad set gives it 100% of the budget.', 400, 'VALIDATION_ERROR');
    return [100];
  }
  if (p >= 100) throw new AppError('Other ad sets would be left with nothing. Give this ad set less than 100%.', 400, 'VALIDATION_ERROR');
  const others = percents.reduce((s, v, i) => (i === index ? s : s + Number(v)), 0);
  return percents.map((v, i) => (i === index ? p : (Number(v) / others) * (100 - p)));
};

module.exports = { BUDGET_TYPES, allocateBudget, rebalance, splitUnits, cleanWeights };
