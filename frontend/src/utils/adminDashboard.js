// Overview and Checks: wording, and the numbers a chart is drawn from. Pure helpers.
export const LEVEL_WORDS = { problem: 'Problem', todo: 'To do', info: 'Coming up' };
export const SETUP_WORDS = { ok: 'Ready', warn: 'Look at this', fail: 'Not ready' };
export const JOB_WORDS = { ok: 'Running', failed: 'Last run failed', silent: 'Not running' };
export const MODE_TEXT = { off: 'not charged', shadow: 'measured, not charged', enforce: 'charged' };

export const monthText = (key, style = 'short') => new Date(`${key}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: style, year: style === 'long' ? 'numeric' : undefined, timeZone: 'UTC' });

// A clean top for the axis: 1, 2 or 5 times a power of ten, in four steps or fewer.
export const axisFor = (max) => {
  if (!(max > 0)) return { top: 1, ticks: [0] };
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * power).find((s) => s >= rough);
  const count = Math.ceil(max / step - 1e-9);
  return { top: step * count, ticks: Array.from({ length: count + 1 }, (_, i) => Number((i * step).toPrecision(12))) };
};
export const axisText = (n) => (n >= 100000 ? `₹${Number((n / 100000).toPrecision(3))} L` : `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);

export const modesText = (modes) => ['enforce', 'shadow', 'off'].filter((k) => modes[k]).map((k) => `${modes[k].toLocaleString('en-IN')} ${MODE_TEXT[k]}`).join(' · ') || 'No businesses yet';

// What the Checks page sends to confirm: exactly the prices that were on the screen.
export const confirmBody = (unconfirmed) => ({
  actions: Object.fromEntries(unconfirmed.actions.map((a) => [a.key, a.credits])),
  plans: Object.fromEntries(unconfirmed.plans.map((p) => [p.slug, p.pricePaise])),
});
