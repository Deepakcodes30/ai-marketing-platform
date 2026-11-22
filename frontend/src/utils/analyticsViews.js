// Analytics > Overview and Analytics > AI Insights each hold a few views of one subject, picked with ?view=.
// This is the one place that says which views exist and where each one lives.
export const OVERVIEW_VIEWS = [
  { key: 'summary', label: 'Summary', note: 'The numbers that matter, anything that needs you, and what the AI found' },
  { key: 'metrics', label: 'All metrics', note: 'Every marketing metric, by area, with a report you can download' },
  { key: 'health', label: 'Health history', note: 'Every Marketing Health score so far, area by area' },
];
export const INSIGHT_VIEWS = [
  { key: 'insights', label: 'Insights', note: 'What the AI learned and what to do next' },
  { key: 'learning', label: 'Learning loop', note: 'What your campaigns showed worked and failed, and whether the next one did better' },
  { key: 'content-dna', label: 'Content DNA', note: 'How your own published posts performed, and what the generators learn from it' },
];

const first = (v) => (Array.isArray(v) ? v[0] : v);
// The view that opens: the one asked for if it exists, otherwise the first.
export const analyticsView = (views, key) => views.find((v) => v.key === first(key)) || views[0];
export const OVERVIEW_BASE = '/analytics';
export const INSIGHTS_BASE = '/insights';
export const viewHref = (base, key) => `${base}?view=${key}`;
