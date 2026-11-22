import { groupPosts } from './content';
// What the Home page says, as plain functions of data the app already fetches (no React, no network), so every sentence and ordering rule can be tested.
// Nothing here invents a number: a value that is not known stays null and the page shows an honest "not yet" instead.

const PLATFORM_NAMES = { instagram: 'Instagram', facebook: 'Facebook', linkedin: 'LinkedIn', twitter: 'X', x: 'X', tiktok: 'TikTok', youtube: 'YouTube', pinterest: 'Pinterest', threads: 'Threads' };
const platformName = (p) => PLATFORM_NAMES[String(p || '').toLowerCase()] || (p ? String(p).charAt(0).toUpperCase() + String(p).slice(1) : 'A social');

const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || '';

export const greeting = (hour, name) => {
  const h = Number.isFinite(hour) ? hour : 12;
  const part = h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  const n = firstName(name);
  return `${part}${n ? `, ${n}` : ''}.`;
};

// ------------------------------------------------------------------ needs attention

// Most urgent first. `count` items show a number; `flag` items show a call to action. Destinations are the existing pages.
const COUNT_ITEMS = [
  ['escalatedComplaintCount', 'Escalated complaint(s)', '/inbox'],
  ['pendingApprovalCount', 'Post(s) awaiting approval', '/content/library?type=posts'],
  ['contentItemsReadyCount', 'Generated post(s) ready to review', '/content/library?type=batches'],
  ['draftCampaignCount', 'Campaign draft(s) to review', '/ads/campaigns?view=drafts'],
  ['googleDraftCampaignCount', 'Google campaign draft(s) to review', '/ads/campaigns?view=drafts&platform=google'],
  ['pendingOptimizationCount', 'Optimization action(s) awaiting review', '/ads/campaigns?view=optimization'],
  ['activeAnomalyCount', 'Campaign anomal(y/ies) detected', '/ads/campaigns?view=manage&platform=meta'],
  ['unreadInboxCount', 'Unread inbox item(s)', '/inbox'],
  ['unanalyzedAdCount', 'Ad(s) ready to analyze', '/ads/creative?view=analysis&platform=meta'],
  ['unanalyzedGoogleAdCount', 'Google ad(s) ready to analyze', '/ads/creative?view=analysis&platform=google'],
];
const FLAG_ITEMS = [
  ['readyForDnaReport', 'Enough data for a Creative DNA report', '/ads/creative?view=dna&platform=meta', 'Generate it'],
  ['readyForGoogleAdDnaReport', 'Enough data for a Google Ad Copy DNA report', '/ads/creative?view=analysis&platform=google', 'Generate it'],
];

// A connection that stopped working is more urgent than any queue, so it comes first. `connections`: { social: [{platform,accountName,status}], meta: [...], google: [...] }.
// A paused social account was paused on purpose, so it is not a problem.
export const connectionProblems = (connections = {}) => {
  const out = [];
  for (const a of connections.social || []) {
    if (a && a.status && a.status !== 'connected' && a.status !== 'paused') out.push({ key: `social:${a.id || a.platform}`, kind: 'flag', label: `${platformName(a.platform)} connection needs reconnecting${a.accountName ? ` (${a.accountName})` : ''}`, href: '/settings/accounts?view=social', cta: 'Reconnect' });
  }
  for (const a of connections.meta || []) if (a && a.status === 'revoked') out.push({ key: `meta:${a.id}`, kind: 'flag', label: 'A Meta ad account lost access', href: '/ads/campaigns?view=manage&platform=meta', cta: 'Reconnect' });
  for (const a of connections.google || []) if (a && a.status === 'revoked') out.push({ key: `google:${a.id}`, kind: 'flag', label: 'A Google Ads account lost access', href: '/ads/campaigns?view=manage&platform=google', cta: 'Reconnect' });
  return out;
};

export const attentionItems = (attn = {}, connections = {}) => {
  const items = connectionProblems(connections);
  for (const [key, label, href] of COUNT_ITEMS) if (attn[key]) items.push({ key, kind: 'count', label, count: attn[key], href });
  for (const [key, label, href, cta] of FLAG_ITEMS) if (attn[key]) items.push({ key, kind: 'flag', label, href, cta });
  return items;
};

export const attentionHeadline = (items) => {
  const n = items.length;
  if (n === 0) return 'Nothing needs your attention right now.';
  return n === 1 ? '1 thing needs your attention.' : `${n} things need your attention.`;
};

// ------------------------------------------------------------------ the numbers

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
// a stored number that may arrive as text; null, undefined and '' are NOT zero
const toNum = (v) => (v === null || v === undefined || v === '' ? null : (Number.isFinite(Number(v)) ? Number(v) : null));
const fmtInt = (v) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(v);
const fmtCompact = (v) => (Math.abs(v) >= 10000 ? new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(v) : fmtInt(v));

// Four small, honest numbers. `dashboard` is the 30-day marketing dashboard; `dna` is the Content DNA overview. A tile whose number is not known has value null.
export const kpiTiles = (dashboard, dna) => {
  const d = dashboard || {};
  const roas = num(d.roas && d.roas.value); const spend = num(d.spend && d.spend.value); const revenue = num(d.revenue && d.revenue.value);
  const conv = num(d.conversionRate && d.conversionRate.value); const growth = num(d.organicGrowth && d.organicGrowth.value); const leads = num(d.leads && d.leads.value);
  const days = d.daysCovered || 30;
  const a = (dna && dna.analysis) || {};
  const measured = num(a.postsMeasured);
  const best = dna && Array.isArray(dna.recommendations) ? dna.recommendations.find((r) => r.type === 'lean_into') : null;
  return [
    {
      key: 'content', label: 'Content', href: '/analytics/content',
      value: measured ? `${fmtInt(measured)} post${measured === 1 ? '' : 's'} measured` : null,
      detail: measured ? (best ? `Doing best: ${bestPhrase(best)}` : a.sufficientData ? 'Your posts perform much alike' : 'Too few posts to see a pattern yet') : null,
      empty: 'No published posts measured yet',
    },
    {
      key: 'ads', label: 'Ads', href: '/analytics/ads',
      value: roas !== null ? `${roas.toFixed(2)}x ROAS` : null,
      detail: spend !== null ? `${fmtCompact(spend)} spent, last ${days} days` : null,
      empty: 'No ad data yet',
    },
    {
      key: 'audience', label: 'Audience', href: '/analytics/audience',
      value: growth !== null ? `${growth > 0 ? '+' : ''}${fmtInt(growth)} followers` : null,
      detail: growth !== null ? `Last ${days} days${leads !== null ? ` · ${fmtInt(leads)} lead${leads === 1 ? '' : 's'} in your inbox` : ''}` : (leads !== null && leads > 0 ? `${fmtInt(leads)} lead${leads === 1 ? '' : 's'} in your inbox` : null),
      empty: 'No follower history yet',
    },
    {
      key: 'revenue', label: 'Revenue', href: '/analytics',
      value: revenue !== null ? `${fmtCompact(revenue)} tracked` : null,
      detail: revenue !== null ? `Through connected ad platforms${conv !== null ? ` · ${conv.toFixed(1)}% of clicks convert` : ''}` : null,
      empty: 'No tracked revenue yet',
    },
  ];
};

const bestPhrase = (rec) => String(rec.text || '').replace(/^Lean into\s+/i, '') || String(rec.value || '');

// ------------------------------------------------------------------ the AI CMO plan and the setup list

const PRIORITY = { high: 0, medium: 1, low: 2 };
const sentence = (t) => String(t || '').trim();

// The AI CMO's plan, ready to show: what needs a decision (most important first), what is deliberately left alone, and where the briefing came from.
export const planView = (plan) => {
  if (!plan) return null;
  const items = (plan.items || []).filter(Boolean);
  return {
    briefing: plan.briefing || '',
    source: plan.briefingSource === 'ai' ? 'Briefing written by AI from the plan below' : 'Briefing written by the platform',
    checkedAt: plan.checkedAt || null,
    brainVersion: plan.businessBrainVersion || null,
    readiness: plan.readiness || [],
    doing: items.filter((i) => i.kind === 'do').sort((a, b) => (PRIORITY[a.priority] ?? 3) - (PRIORITY[b.priority] ?? 3)),
    holding: items.filter((i) => i.kind === 'hold'),
  };
};

// The full setup list, in order and numbered. Collapsed it shows only the next few steps still to do, so the list stays short for someone who is nearly done;
// expanded it shows every step. Nothing is dropped: `hidden` says how many are not shown.
export const setupView = (items, { showAll = false, preview = 3 } = {}) => {
  const numbered = (items || []).filter(Boolean).map((item, index) => ({ ...item, number: index + 1 }));
  const total = numbered.length;
  const done = numbered.filter((i) => i.complete).length;
  const pending = numbered.filter((i) => !i.complete);
  const visible = showAll ? numbered : pending.slice(0, preview);
  return { total, done, percent: total ? Math.round((done / total) * 100) : 0, complete: total > 0 && done === total, next: pending[0] || null, visible, hidden: total - visible.length };
};

// ------------------------------------------------------------------ what the AI has learned

const STATUS_RANK = { confirmed: 0, supported: 1 };
// The ledger's trusted learnings, strongest first. A seen-once idea or a reversed one is not shown as something the AI "learned".
export const learned = (ledger, dna, { max = 3 } = {}) => {
  const items = ((ledger && ledger.learnings) || [])
    .filter((l) => l && l.claim && STATUS_RANK[l.status] !== undefined)
    .sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || new Date(b.lastObservedAt || 0) - new Date(a.lastObservedAt || 0))
    .slice(0, max)
    .map((l) => ({ id: l.id, claim: l.claim, status: l.status, kind: l.kind, steering: true }));
  return { headline: (dna && dna.headline) || null, items };
};

// ------------------------------------------------------------------ health, report, audit

const HEALTH_DIMENSIONS = [['contentScore', 'Content'], ['adsScore', 'Ads'], ['conversionScore', 'Conversion'], ['retentionScore', 'Retention'], ['brandScore', 'Brand'], ['customerAcquisitionScore', 'Customer acquisition']];
export const scoreTone = (s) => (s >= 70 ? 'good' : s >= 40 ? 'fair' : 'poor');

export const healthSummary = (scores) => {
  const latest = Array.isArray(scores) ? scores[0] : null;
  if (!latest || toNum(latest.overallScore) === null) return null;
  const known = HEALTH_DIMENSIONS.map(([k, label]) => ({ label, score: num(latest[k]) })).filter((d) => d.score !== null);
  const sorted = [...known].sort((a, b) => a.score - b.score);
  const prev = Array.isArray(scores) && scores[1] ? toNum(scores[1].overallScore) : null;
  const score = toNum(latest.overallScore);
  return {
    score, tone: scoreTone(score), date: latest.createdAt || null,
    change: prev === null ? null : score - prev,
    weakest: sorted.length > 1 ? sorted[0] : null, strongest: sorted.length > 1 ? sorted[sorted.length - 1] : null,
    basedOn: latest.supportingData && latest.supportingData.dimensionsIncludedInOverall != null ? latest.supportingData.dimensionsIncludedInOverall : known.length,
  };
};

const firstSentence = (t, max = 240) => {
  const s = String(t || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  const m = s.match(/^.*?[.!?](?=\s|$)/);
  const one = m ? m[0] : s;
  return one.length > max ? `${one.slice(0, max - 1).trimEnd()}…` : one;
};
export const reportSummary = (reports) => {
  const r = Array.isArray(reports) ? reports[0] : null;
  if (!r) return null;
  return { periodStart: r.periodStart, periodEnd: r.periodEnd, happened: firstSentence(r.whatHappened), learned: firstSentence(r.whatWeLearned), next: firstSentence(r.whatToDoNext) };
};

const AUDIT_LABELS = { brand: 'Brand', website: 'Website', competitor: 'Competitors', content: 'Content', social: 'Social', advertising: 'Advertising', conversion: 'Conversion' };
// The latest audit's weakest areas with the first thing it says to fix there. Dimensions that were not available are never reported as findings.
export const auditFindings = (audits, { max = 3 } = {}) => {
  const a = Array.isArray(audits) ? audits[0] : null;
  if (!a || !a.dimensions) return null;
  const dims = Object.entries(a.dimensions).filter(([, d]) => d && d.available && toNum(d.score) !== null).map(([k, d]) => ({ key: k, label: AUDIT_LABELS[k] || k, score: toNum(d.score), text: sentence((d.weaknesses || [])[0] || (d.recommendations || [])[0] || d.summary) })).filter((d) => d.text);
  dims.sort((x, y) => x.score - y.score);
  return { score: toNum(a.overallScore), date: a.createdAt || null, findings: dims.slice(0, max), scored: a.categoriesScored != null ? a.categoriesScored : dims.length };
};

// Recent activity on Home: the latest posts that were really published (status "published"), newest first, from the posts the app already lists.
export const recentPublished = (posts, max = 5) => groupPosts(posts).published.slice(0, max).map((p) => {
  const d = new Date(p.publishedAt || p.scheduledAt || p.createdAt || '');
  const caption = String(p.caption || '').replace(/\s+/g, ' ').trim();
  return { id: p.id, where: (p.socialAccount && p.socialAccount.accountName) || p.platform || 'a connected account', when: Number.isNaN(d.getTime()) ? 'recently' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), caption: caption.length > 100 ? `${caption.slice(0, 100).trimEnd()}…` : caption };
});
