// The rules that decide when an experiment may be judged. Each ad (variant) needs this much evidence before a winner can be called, and the test stops waiting after a
// maximum number of days. The server has sensible defaults for each deciding metric and fixes the lowest allowed values; these functions let the person see them,
// change them, and be told in words when a value will not do.

export const RULE_FIELDS = [
  { key: 'minDays', label: 'Run for at least (days)', help: 'No winner is called before this many days, however good it looks.' },
  { key: 'maxDays', label: 'Stop waiting after (days)', help: 'If there is still no clear winner by then, the test ends as inconclusive.' },
  { key: 'minImpressions', label: 'Least impressions per ad', help: 'How many times each ad must have been shown.' },
  { key: 'minEvents', label: 'Least per ad', help: '' }, // the label depends on the deciding metric
];

// What the "events" are, in words, for the deciding metric (ctr counts clicks; the others count conversions).
export const eventsWord = (metric, metrics) => (metrics && metrics[metric] && metrics[metric].eventLabel) || (metric === 'ctr' ? 'clicks' : 'conversions');
export const ruleLabel = (field, metric, metrics) => (field.key === 'minEvents' ? `Least ${eventsWord(metric, metrics)} per ad` : field.label);
export const ruleHelp = (field, metric, metrics) => (field.key === 'minEvents' ? `How many ${eventsWord(metric, metrics)} each ad must have had.` : field.help);

const toNumber = (v) => (v === '' || v == null ? null : Number(v));

// What the server would use if nothing is typed: { minDays, maxDays, minImpressions, minEvents } for the metric, or {} while it is not known.
export const defaultsFor = (metric, defaults) => (defaults && defaults[metric]) || {};

// Only the fields the person filled in, as whole numbers. Left blank = the server's default, so it is not sent.
export const rulesPayload = (rules) => {
  const out = {};
  RULE_FIELDS.forEach(({ key }) => { const n = toNumber(rules && rules[key]); if (n != null && Number.isFinite(n)) out[key] = n; });
  return out;
};

// How many fields differ from blank, for the "Advanced" hint.
export const rulesChanged = (rules) => Object.keys(rulesPayload(rules)).length;

// A message in words when a value will not do, or '' when all is well. `limits` come from the server: { minDaysFloor, maxDaysCeiling, minImpressionsFloor, minEventsFloor }.
export const rulesProblem = (rules, { metric, defaults, limits, metrics } = {}) => {
  const given = rulesPayload(rules); const d = defaultsFor(metric, defaults); const lim = limits || {};
  for (const { key } of RULE_FIELDS) {
    const raw = rules && rules[key];
    if (raw !== '' && raw != null && !Number.isInteger(Number(raw))) return `${ruleLabel(RULE_FIELDS.find((f) => f.key === key), metric, metrics)} must be a whole number.`;
  }
  const minDays = given.minDays ?? d.minDays; const maxDays = given.maxDays ?? d.maxDays;
  if (given.minDays != null && lim.minDaysFloor && given.minDays < lim.minDaysFloor) return `A test needs to run for at least ${lim.minDaysFloor} days to mean anything.`;
  if (given.maxDays != null && lim.maxDaysCeiling && given.maxDays > lim.maxDaysCeiling) return `A test can wait at most ${lim.maxDaysCeiling} days.`;
  if (Number.isFinite(minDays) && Number.isFinite(maxDays) && maxDays < minDays) return given.maxDays != null && given.minDays == null ? `"Stop waiting" must be at least ${minDays} days, the least a test runs.` : '"Stop waiting after" cannot be fewer days than "Run for at least".';
  if (given.minImpressions != null && lim.minImpressionsFloor && given.minImpressions < lim.minImpressionsFloor) return `Each ad needs at least ${lim.minImpressionsFloor} impressions for a fair comparison.`;
  if (given.minEvents != null && lim.minEventsFloor && given.minEvents < lim.minEventsFloor) return `Each ad needs at least ${lim.minEventsFloor} ${eventsWord(metric, metrics)} for a fair comparison.`;
  if (Object.values(given).some((n) => n < 1)) return 'Each rule must be at least 1.';
  return '';
};

// One line on an experiment's card: what it needs before it can be judged.
export const rulesSummary = (e, metrics) => {
  if (!e || !Number.isFinite(e.minDays)) return '';
  return `Judged after at least ${e.minDays} days, ${Number(e.minImpressions).toLocaleString()} impressions and ${Number(e.minEvents).toLocaleString()} ${eventsWord(e.metric, metrics)} per ad; ends as inconclusive after ${e.maxDays} days.`;
};
