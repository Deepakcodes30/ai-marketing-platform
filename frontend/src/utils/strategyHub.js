// The "Strategy & voice" page as plain functions (no React, no network). It only reads what the three existing pages already store - nothing is copied or moved.

const clean = (s) => String(s == null ? '' : s).trim();
const day = (iso) => { const t = iso ? new Date(iso) : null; return t && Number.isFinite(t.getTime()) ? t.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : null; };

// The three things, in the order they are used, each with where it is edited (the existing page) and where the AI uses it.
export const STRATEGY_PARTS = [
  { key: 'strategy', title: 'Content strategy', href: '/content-strategy', usedFor: 'Used automatically when your content calendar is planned.', manage: 'Open strategy', create: 'Create a strategy' },
  { key: 'pillars', title: 'Content pillars', href: '/content-pillars', usedFor: 'Used automatically when calendars and content are planned. You can also pick one in Create.', manage: 'Manage pillars', create: 'Add pillars' },
  { key: 'voice', title: 'Brand voice', href: '/brand-voice', usedFor: 'Followed automatically whenever the AI writes for your brand.', manage: 'Edit voice', create: 'Set your voice' },
];

// Newest strategy first. The strategy in use is the latest one (that is the one the calendar planner reads).
export const strategySummary = (strategies) => {
  const list = (Array.isArray(strategies) ? strategies : []).filter((x) => x && x.id != null);
  if (list.length === 0) return { state: 'empty' };
  const latest = list.slice().sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))[0];
  const s = latest.strategy || {};
  return { state: 'set', updated: day(latest.createdAt), count: list.length, frequency: clean(s.frequency) || null };
};

export const pillarSummary = (pillars) => {
  const list = (Array.isArray(pillars) ? pillars : []).filter((p) => p && clean(p.name));
  if (list.length === 0) return { state: 'empty' };
  return { state: 'set', count: list.length, names: list.slice(0, 6).map((p) => clean(p.name)), more: Math.max(list.length - 6, 0) };
};

// A voice counts as set when it has something the AI can follow. An empty saved profile is "not set".
export const voiceSummary = (profile) => {
  const p = profile || {};
  const arr = (v) => (Array.isArray(v) ? v.filter((x) => clean(x)) : []);
  const use = arr(p.wordsToUse); const avoid = arr(p.wordsToAvoid); const always = arr(p.alwaysRules); const never = arr(p.neverRules); const fmt = arr(p.formattingRules);
  const tone = clean(p.emotionalTone); const style = clean(p.sentenceStyle);
  if (!use.length && !avoid.length && !always.length && !never.length && !fmt.length && !tone && !style) return { state: 'empty' };
  return { state: 'set', tone: tone || null, style: style || null, wordsToUse: use.slice(0, 5), wordsToAvoid: avoid.slice(0, 5), rules: always.length + never.length + fmt.length };
};

// One line each for the "is it ready" strip at the top.
export const readiness = ({ strategy, pillars, voice }) => {
  const parts = [['Strategy', strategy], ['Pillars', pillars], ['Voice', voice]];
  const missing = parts.filter(([, v]) => v && v.state === 'empty').map(([n]) => n);
  const unknown = parts.filter(([, v]) => !v).map(([n]) => n);
  if (unknown.length) return null;
  return missing.length === 0 ? 'All three are set. The AI uses them automatically.' : `Not set up yet: ${missing.join(', ')}. The AI still works without them, but its writing is more generic.`;
};
