// The Strategy page as plain functions (no React, no network): what each section says about itself, how a saved version is described, and the two
// small guesses that turn a KPI line into a trackable goal.

const clean = (s) => String(s == null ? '' : s).trim();
const day = (iso) => { const t = iso ? new Date(iso) : null; return t && Number.isFinite(t.getTime()) ? t.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''; };

export const SECTION_LABELS = { marketing: 'Marketing strategy', content: 'Content strategy' };

// What the page shows for the current version: each section is "set" (with when it was made and its own number) or "empty".
export const sectionStates = (current) => {
  const c = current || null;
  return {
    marketing: c && c.marketing ? { state: 'set', version: c.marketingVersion, made: day(c.marketingAt), goal: clean(c.goal) || null } : { state: 'empty' },
    content: c && c.content ? { state: 'set', version: c.contentVersion, made: day(c.contentAt) } : { state: 'empty' },
  };
};

// One line for the history list.
export const describeVersion = (v) => {
  const what = v.section === 'content' ? 'Content strategy made' : 'Marketing strategy made';
  const goal = v.section === 'marketing' && clean(v.goal) ? ` for: ${clean(v.goal)}` : '';
  return { title: `Version ${v.version}`, line: `${what}${goal}`, date: day(v.createdAt), imported: v.origin === 'migrated' };
};

// Only the newest version can be removed (the backend enforces the same rule).
export const removableVersionId = (versions) => (Array.isArray(versions) && versions.length > 0 ? versions[0].id : null);

// A saved version's header: "Version 4 of 4", or the position among the saved ones.
export const strategyHeadline = (data) => {
  const versions = (data && data.versions) || [];
  if (versions.length === 0) return 'No strategy yet.';
  const c = data.current;
  const states = sectionStates(c);
  const missing = [states.marketing.state === 'empty' && 'marketing', states.content.state === 'empty' && 'content'].filter(Boolean);
  return `Version ${c.version}, saved ${day(c.createdAt)}.${missing.length ? ` Not made yet: ${missing.join(' and ')} strategy.` : ''}`;
};

// ---- turning a KPI from the marketing strategy into a tracked goal (best guesses the person confirms) ----

export const METRIC_OPTIONS = [
  { value: 'revenue', label: 'Revenue', keywords: ['revenue', 'sales', 'income'] },
  { value: 'customers', label: 'Customers', keywords: ['customer', 'buyer'] },
  { value: 'leads', label: 'Leads', keywords: ['lead', 'signup', 'sign-up'] },
  { value: 'roas', label: 'ROAS', keywords: ['roas', 'return on ad spend'] },
  { value: 'cac', label: 'CAC', keywords: ['cac', 'acquisition cost'] },
  { value: 'website_traffic', label: 'Website traffic', keywords: ['traffic', 'visit', 'session'] },
  { value: 'social_growth', label: 'Social growth', keywords: ['follower', 'social', 'subscriber'] },
  { value: 'engagement', label: 'Engagement', keywords: ['engagement', 'like', 'comment', 'share'] },
];

// The two systems do not share a schema, so this is a starting guess for the person to confirm or correct, not a guarantee.
export const guessMetric = (kpiMetricText) => {
  const lower = clean(kpiMetricText).toLowerCase();
  const match = METRIC_OPTIONS.find((m) => m.keywords.some((k) => lower.includes(k)));
  return match ? match.value : 'revenue';
};

// "₹50 lakh by month 6" -> 5000000, "3.5x" -> 3.5. Understands the Indian "lakh" and "crore" shorthand the example goals use.
export const guessTargetValue = (targetText) => {
  if (!targetText) return '';
  const lower = String(targetText).toLowerCase();
  const numberMatch = lower.match(/[\d,]+\.?\d*/);
  if (!numberMatch) return '';
  let value = parseFloat(numberMatch[0].replace(/,/g, ''));
  if (lower.includes('crore')) value *= 10000000;
  else if (lower.includes('lakh')) value *= 100000;
  else if (lower.includes('k') && !lower.includes('lakh')) value *= 1000;
  return value;
};
