// Will a marketing goal be met by its date? A projection from the check-ins the person (or the platform) has logged, with an honest range - never a single confident number.
//
// Method: fit a straight line through the check-ins (value against date) and project it to the target date. The range is an 80% prediction interval from how far the check-ins
// scatter around that line, widened the further ahead we look. Few check-ins give a wide range, so the verdict is "uncertain" rather than falsely precise. It needs at least
// MIN_CHECKINS check-ins spread over at least MIN_SPAN_DAYS; otherwise it says there is not enough to project.
//
// Assumption stated to the person: each check-in is read as the value of the metric at that date (the same way the goal page compares the latest check-in with the target).

const MIN_CHECKINS = 3;
const MIN_SPAN_DAYS = 14;
const LOWER_IS_BETTER = new Set(['cac']);
const T80 = { 1: 3.078, 2: 1.886, 3: 1.638, 4: 1.533, 5: 1.476, 6: 1.44, 7: 1.415, 8: 1.397, 9: 1.383, 10: 1.372 };
const tCrit = (df) => T80[df] || (df > 10 ? 1.3 : 3.078);
const DAY = 864e5;
const r2 = (v) => Math.round(v * 100) / 100;

// goal: { metric, targetValue, targetDate }, checkins: [{ at, value }]
const forecastGoal = ({ goal, checkins, now = new Date() }) => {
  const lowerBetter = LOWER_IS_BETTER.has(goal.metric);
  const target = Number(goal.targetValue);
  const pts = (checkins || []).map((c) => ({ t: new Date(c.at).getTime(), y: Number(c.value) })).filter((p) => Number.isFinite(p.t) && Number.isFinite(p.y)).sort((a, b) => a.t - b.t);
  const base = { metric: goal.metric, target, lowerIsBetter: lowerBetter, checkins: pts.length };
  const targetT = goal.targetDate ? new Date(`${String(goal.targetDate).slice(0, 10)}T00:00:00Z`).getTime() : null;
  if (!targetT) return { ...base, state: 'no_date', note: 'This goal has no target date, so there is nothing to project to.' };
  const latest = pts.at(-1);
  const met = (v) => (lowerBetter ? v <= target : v >= target);
  if (latest && met(latest.y)) return { ...base, state: 'achieved', latest: latest.y, note: 'The latest check-in already meets the target.' };
  if (targetT < now.getTime()) return { ...base, state: 'ended', latest: latest?.y ?? null, note: latest ? 'The target date has passed and the latest check-in did not reach the target.' : 'The target date has passed and nothing was logged.' };
  const span = pts.length ? (pts.at(-1).t - pts[0].t) / DAY : 0;
  if (pts.length < MIN_CHECKINS || span < MIN_SPAN_DAYS) {
    return { ...base, state: 'insufficient', latest: latest?.y ?? null, note: `Not enough to project yet: it needs at least ${MIN_CHECKINS} check-ins spread over ${MIN_SPAN_DAYS} days (there ${pts.length === 1 ? 'is 1 check-in' : `are ${pts.length}`} over ${Math.floor(span)} days).` };
  }

  const n = pts.length;
  const x = pts.map((p) => (p.t - pts[0].t) / DAY);
  const xm = x.reduce((a, b) => a + b, 0) / n; const ym = pts.reduce((a, p) => a + p.y, 0) / n;
  const sxx = x.reduce((a, v) => a + (v - xm) ** 2, 0);
  const slope = sxx > 0 ? x.reduce((a, v, i) => a + (v - xm) * (pts[i].y - ym), 0) / sxx : 0;
  const intercept = ym - slope * xm;
  const resid = x.reduce((a, v, i) => a + (pts[i].y - (intercept + slope * v)) ** 2, 0);
  const s = Math.sqrt(resid / (n - 2));
  const x0 = (targetT - pts[0].t) / DAY;
  const expected = intercept + slope * x0;
  const half = tCrit(n - 2) * s * Math.sqrt(1 + 1 / n + (x0 - xm) ** 2 / sxx);
  const low = expected - half; const high = expected + half;
  const worst = lowerBetter ? high : low; const best = lowerBetter ? low : high;
  const state = met(worst) ? 'on_track' : !met(best) ? 'off_track' : 'uncertain';
  const daysLeft = Math.ceil((targetT - now.getTime()) / DAY);
  const needPerDay = daysLeft > 0 ? (target - latest.y) / daysLeft : null;
  return {
    ...base, state, latest: latest.y, expected: r2(expected), low: r2(low), high: r2(high), slopePerDay: Number(slope.toFixed(4)), requiredPerDay: needPerDay == null ? null : Number(needPerDay.toFixed(4)), daysLeft,
    note: `${state === 'on_track' ? 'Even the cautious end of the range reaches the target.' : state === 'off_track' ? 'Even the optimistic end of the range falls short of the target.' : 'The range includes both reaching and missing the target.'} A projection from ${n} check-ins (80% range), not a promise.`,
  };
};

module.exports = { MIN_CHECKINS, MIN_SPAN_DAYS, forecastGoal };
