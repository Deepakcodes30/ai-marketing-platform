// The Health Score over time: what changed since last time, how each score came about, and a small trend line. Scores come newest first (as the server lists them).

const DAY = 24 * 60 * 60 * 1000;

// -> { delta, direction: 'up' | 'down' | 'same', from: Date } comparing the latest score with the one before it, or null when there is only one.
export const changeSince = (scores = []) => {
  if (!Array.isArray(scores) || scores.length < 2) return null;
  const [latest, previous] = scores; const delta = Number(latest.overallScore) - Number(previous.overallScore);
  if (!Number.isFinite(delta)) return null;
  return { delta, direction: delta > 0 ? 'up' : delta < 0 ? 'down' : 'same', from: new Date(previous.createdAt) };
};

export const changeText = (change) => {
  if (!change) return '';
  if (change.direction === 'same') return 'No change since the last score';
  return `${change.direction === 'up' ? 'Up' : 'Down'} ${Math.abs(change.delta)} since the last score`;
};

// How a score came about: the weekly job records 'scheduled'; a hand calculation records 'manual'; older scores recorded neither.
export const triggerLabel = (score) => {
  const t = score && score.supportingData && score.supportingData.trigger;
  return t === 'scheduled' ? 'Recorded automatically' : t === 'manual' ? 'Calculated by you' : '';
};

// When the next automatic score is expected: about a week after the latest, or "within a day" when that is already past.
export const nextAutoText = (latest, now = Date.now()) => {
  if (!latest || !latest.createdAt) return 'The first score is recorded automatically within a day.';
  const due = new Date(latest.createdAt).getTime() + 7 * DAY - 12 * 60 * 60 * 1000;
  if (due <= now + DAY) return 'The next score is recorded automatically within a day.';
  return `The next score is recorded automatically around ${new Date(due).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}.`;
};

// Oldest first, for drawing: [{ id, score, date }]
export const trendPoints = (scores = []) => (Array.isArray(scores) ? scores : []).filter((s) => s && Number.isFinite(Number(s.overallScore))).map((s) => ({ id: s.id, score: Number(s.overallScore), date: s.createdAt })).reverse();

// An SVG polyline for the points on a fixed 0-100 scale (so a flat 80 looks flat, not like a climb). null when there is nothing to draw a line between.
export const sparklinePoints = (points, width = 240, height = 48, pad = 4) => {
  if (!Array.isArray(points) || points.length < 2) return null;
  const step = (width - pad * 2) / (points.length - 1);
  return points.map((p, i) => `${(pad + i * step).toFixed(1)},${(height - pad - (Math.max(0, Math.min(100, p.score)) / 100) * (height - pad * 2)).toFixed(1)}`).join(' ');
};
