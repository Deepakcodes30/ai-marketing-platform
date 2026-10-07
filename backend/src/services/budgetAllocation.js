// Cross-campaign budget allocation, as pure functions: given what each campaign has earned on real, undisturbed days, decide whether moving a little budget from one campaign to
// another would be worth it - and say honestly what it might gain.
//
// Principles (the same ones as everywhere else in the optimizer):
//   - Only campaigns the optimizer would itself be allowed to change are compared (not in an observation window, not in an experiment, enough undisturbed evidence).
//   - A difference must be statistically real AND big enough to matter (>= MIN_RATIO) before any money moves. "Balanced" is a first-class answer.
//   - One small move at a time: at most MAX_STEP (15%) of either campaign's budget, the same step the optimizer uses, and only ONE move per plan - so the effect can be seen
//     before another is proposed.
//   - It is a RECOMMENDATION with a forecast. It never moves money.
//   - The forecast is an assumption-based projection, not a promise. More money into a campaign rarely earns at its average rate (the cheap conversions get used first), so the
//     receiving campaign is assumed to earn only a fraction of its average return on the extra money; the donor is assumed to lose its full average return. The range shows what
//     happens if that fraction is pessimistic, expected or optimistic.

const { poissonRateTest, SIGNIFICANCE_ALPHA } = require('./optimizationGate.service');

const MAX_STEP = 0.15;
const MIN_RATIO = 1.25;
const MIN_MOVE = 1; // in the campaigns' currency
const MARGINAL = { pessimistic: 0.4, expected: 0.7, optimistic: 1.0 };
const HORIZON_DAYS = 7;

const num = (v) => Number(v || 0);
const r2 = (v) => Math.round(v * 100) / 100;
const convPerSpend = (c) => (num(c.stable?.spend) > 0 ? num(c.stable.conversions) / num(c.stable.spend) : 0);
const roasOf = (c) => (num(c.stable?.spend) > 0 ? num(c.stable.revenue) / num(c.stable.spend) : 0);

// campaigns: [{ key, platform, name, currency, dailyBudget, stable: { days, spend, conversions, revenue }, canGive: { allowed, reason }, canReceive: { allowed, reason } }]
const allocate = (campaigns) => {
  const list = campaigns.map((c) => ({ ...c, stable: c.stable || { days: 0, spend: 0, conversions: 0, revenue: 0 } }));
  const compared = list.map((c) => ({
    key: c.key, platform: c.platform, name: c.name, currency: c.currency, dailyBudget: num(c.dailyBudget),
    days: c.stable.days, spend: r2(num(c.stable.spend)), conversions: r2(num(c.stable.conversions)), revenue: r2(num(c.stable.revenue)),
    conversionsPerSpend: Number(convPerSpend(c).toFixed(4)), roas: num(c.stable.revenue) > 0 ? Number(roasOf(c).toFixed(2)) : null,
    canGive: Boolean(c.canGive?.allowed), canReceive: Boolean(c.canReceive?.allowed), blockedBecause: [!c.canGive?.allowed && c.canGive?.reason, !c.canReceive?.allowed && c.canReceive?.reason].filter(Boolean)[0] || null,
  }));
  const givers = list.filter((c) => c.canGive?.allowed && num(c.dailyBudget) > 0);
  const takers = list.filter((c) => c.canReceive?.allowed && num(c.dailyBudget) > 0);
  const eligible = new Set([...givers, ...takers].map((c) => c.key));
  if (eligible.size < 2) {
    return { state: 'insufficient', recommendation: null, compared, summary: list.length < 2 ? 'Fewer than two campaigns to compare.' : 'Fewer than two campaigns have enough undisturbed evidence to be compared right now.' };
  }

  let best = null;
  let anyComparable = false;
  for (const to of takers) {
    for (const from of givers) {
      if (to.key === from.key || to.currency !== from.currency) continue;
      anyComparable = true;
      const t = poissonRateTest(num(from.stable.conversions), num(from.stable.spend), num(to.stable.conversions), num(to.stable.spend));
      if (!t.testable || !(t.z > 0) || !(t.p < SIGNIFICANCE_ALPHA)) continue;
      const useRoas = num(from.stable.revenue) > 0 && num(to.stable.revenue) > 0;
      const rTo = useRoas ? roasOf(to) : convPerSpend(to);
      const rFrom = useRoas ? roasOf(from) : convPerSpend(from);
      const ratio = rFrom > 0 ? rTo / rFrom : Infinity;
      if (!(ratio >= MIN_RATIO)) continue;
      if (useRoas && !(roasOf(to) > roasOf(from))) continue; // the money must follow revenue when revenue is tracked, not only conversion counts
      if (!best || ratio > best.ratio) best = { from, to, test: t, useRoas, ratio };
    }
  }
  if (!best) {
    return { state: 'balanced', recommendation: null, compared, summary: anyComparable ? 'No campaign is significantly and meaningfully more efficient than another, so the budget split stays as it is.' : 'The campaigns are in different currencies, so their budgets cannot be compared directly.' };
  }

  const { from, to, test, useRoas, ratio } = best;
  const amount = r2(Math.min(MAX_STEP * num(from.dailyBudget), MAX_STEP * num(to.dailyBudget)));
  if (amount < MIN_MOVE) return { state: 'balanced', recommendation: null, compared, summary: 'The gap is real, but the amount that could safely move in one step is too small to matter.' };

  const rConvTo = convPerSpend(to); const rConvFrom = convPerSpend(from);
  const perDay = (key) => ({ conversions: r2(amount * (MARGINAL[key] * rConvTo - rConvFrom)), ...(useRoas ? { revenue: r2(amount * (MARGINAL[key] * roasOf(to) - roasOf(from))) } : {}) });
  const f = { pessimistic: perDay('pessimistic'), expected: perDay('expected'), optimistic: perDay('optimistic') };
  const mainKey = useRoas ? 'revenue' : 'conversions';
  if (!(f.expected[mainKey] > 0)) {
    return { state: 'balanced', recommendation: null, compared, summary: 'The better campaign leads on average return, but once diminishing returns are allowed for, moving money would not be expected to help.' };
  }
  const verdict = f.pessimistic[mainKey] > 0 ? 'likely_positive' : 'uncertain';
  return {
    state: 'recommend',
    summary: `${from.name} earns less per unit of spend than ${to.name}; moving a small step of budget is expected to help.`,
    compared,
    recommendation: {
      fromKey: from.key, toKey: to.key, fromName: from.name, toName: to.name, fromPlatform: from.platform, toPlatform: to.platform, currency: from.currency,
      amountPerDay: amount, stepPercent: Math.round(MAX_STEP * 100), basis: useRoas ? 'roas' : 'conversions_per_spend',
      returns: { from: useRoas ? Number(roasOf(from).toFixed(2)) : Number(rConvFrom.toFixed(4)), to: useRoas ? Number(roasOf(to).toFixed(2)) : Number(rConvTo.toFixed(4)), ratio: Number.isFinite(ratio) ? Number(ratio.toFixed(2)) : null },
      evidence: { fromConversions: r2(num(from.stable.conversions)), toConversions: r2(num(to.stable.conversions)), fromDays: from.stable.days, toDays: to.stable.days, z: Number(test.z.toFixed(2)), p: Number(test.p.toFixed(4)) },
      forecast: { horizonDays: HORIZON_DAYS, perDay: f, overHorizon: Object.fromEntries(Object.entries(f).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([m, x]) => [m, r2(x * HORIZON_DAYS)]))])), verdict, metric: mainKey },
      assumptions: [
        `The receiving campaign earns ${Math.round(MARGINAL.expected * 100)}% of its average return on the extra money (range ${Math.round(MARGINAL.pessimistic * 100)}%-${Math.round(MARGINAL.optimistic * 100)}%), because extra spend rarely performs as well as the average.`,
        'The campaign giving up budget loses its full average return (a deliberately cautious assumption).',
        'Performance stays as it was over the last undisturbed days. This is a projection, not a promise.',
      ],
    },
  };
};

module.exports = { MAX_STEP, MIN_RATIO, MARGINAL, HORIZON_DAYS, allocate };
