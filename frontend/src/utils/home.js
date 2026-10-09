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
  ['pendingApprovalCount', 'Post(s) awaiting approval', '/scheduler'],
  ['contentItemsReadyCount', 'Generated post(s) ready to review', '/content-batches'],
  ['draftCampaignCount', 'Campaign draft(s) to review', '/campaign-builder'],
  ['googleDraftCampaignCount', 'Google campaign draft(s) to review', '/campaign-builder?platform=google'],
  ['pendingOptimizationCount', 'Optimization action(s) awaiting review', '/optimization'],
  ['activeAnomalyCount', 'Campaign anomal(y/ies) detected', '/meta-ads'],
  ['unreadInboxCount', 'Unread inbox item(s)', '/inbox'],
  ['unanalyzedAdCount', 'Ad(s) ready to analyze', '/creative-intelligence'],
  ['unanalyzedGoogleAdCount', 'Google ad(s) ready to analyze', '/google-creative-intelligence'],
];
const FLAG_ITEMS = [
  ['readyForDnaReport', 'Enough data for a Creative DNA report', '/creative-dna', 'Generate it'],
  ['readyForGoogleAdDnaReport', 'Enough data for a Google Ad Copy DNA report', '/google-creative-intelligence', 'Generate it'],
];

// A connection that stopped working is more urgent than any queue, so it comes first. `connections`: { social: [{platform,accountName,status}], meta: [...], google: [...] }.
// A paused social account was paused on purpose, so it is not a problem.
export const connectionProblems = (connections = {}) => {
  const out = [];
  for (const a of connections.social || []) {
    if (a && a.status && a.status !== 'connected' && a.status !== 'paused') out.push({ key: `social:${a.id || a.platform}`, kind: 'flag', label: `${platformName(a.platform)} connection needs reconnecting${a.accountName ? ` (${a.accountName})` : ''}`, href: '/social-accounts', cta: 'Reconnect' });
  }
  for (const a of connections.meta || []) if (a && a.status === 'revoked') out.push({ key: `meta:${a.id}`, kind: 'flag', label: 'A Meta ad account lost access', href: '/meta-ads', cta: 'Reconnect' });
  for (const a of connections.google || []) if (a && a.status === 'revoked') out.push({ key: `google:${a.id}`, kind: 'flag', label: 'A Google Ads account lost access', href: '/google-ads', cta: 'Reconnect' });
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

// ------------------------------------------------------------------ recommendations, next actions

const PRIORITY = { high: 0, medium: 1, low: 2 };
const sentence = (t) => { const s = String(t || '').trim(); return s ? s : ''; };

// What the AI would tell you: its CMO plan items (what needs a decision) and the Content DNA findings (what works). Maximum four, the most important first.
export const recommendations = (plan, dna, { max = 4 } = {}) => {
  const out = [];
  const doing = ((plan && plan.items) || []).filter((i) => i && i.kind === 'do').sort((a, b) => (PRIORITY[a.priority] ?? 3) - (PRIORITY[b.priority] ?? 3));
  const lean = ((dna && dna.recommendations) || []).filter((r) => r && r.type === 'lean_into').slice(0, 2);
  for (const i of doing.filter((x) => x.priority === 'high')) out.push({ key: `cmo:${i.key}`, source: 'plan', title: i.title, why: sentence((i.why || [])[0]), action: i.action || null });
  for (const r of lean) {
    const pct = r.versusRest && r.versusRest > 1 ? Math.round((r.versusRest - 1) * 100) : null;
    out.push({ key: `dna:${r.dimension}:${r.value}`, source: 'content', title: `Lean into ${bestPhrase(r)}`, why: pct !== null ? `${r.n} of your posts earned ${pct}% more engagement than your others.` : `Seen in ${r.n} of your posts.`, action: { label: 'Create content', href: '/content-calendar' } });
  }
  for (const i of doing.filter((x) => x.priority !== 'high')) out.push({ key: `cmo:${i.key}`, source: 'plan', title: i.title, why: sentence((i.why || [])[0]), action: i.action || null });
  return out.slice(0, max);
};

// Buttons rather than advice: the queue that is waiting on you, then the next setup step, then what the plan suggests, and always a way to start this week's content.
export const nextActions = ({ attn = {}, checklist = [], plan = null, max = 4 } = {}) => {
  const out = [];
  const push = (a) => { if (a.href && !out.some((x) => x.href === a.href)) out.push(a); };
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  if (attn.pendingApprovalCount) push({ key: 'approve', label: `Review ${plural(attn.pendingApprovalCount, 'post', 'posts')} awaiting approval`, href: '/scheduler' });
  if (attn.contentItemsReadyCount) push({ key: 'ready', label: `Review ${plural(attn.contentItemsReadyCount, 'generated post', 'generated posts')}`, href: '/content-batches' });
  if (attn.pendingOptimizationCount) push({ key: 'optimize', label: 'Review campaign optimization', href: '/optimization' });
  if (attn.draftCampaignCount || attn.googleDraftCampaignCount) push({ key: 'drafts', label: 'Review campaign drafts', href: attn.draftCampaignCount ? '/campaign-builder' : '/campaign-builder?platform=google' });
  const step = (checklist || []).find((c) => c && !c.complete);
  if (step) push({ key: `setup:${step.key}`, label: step.label, href: step.href });
  for (const i of ((plan && plan.items) || []).filter((x) => x && x.kind === 'do' && x.action).sort((a, b) => (PRIORITY[a.priority] ?? 3) - (PRIORITY[b.priority] ?? 3))) push({ key: `cmo:${i.key}`, label: i.action.label, href: i.action.href });
  const create = { key: 'create', label: "Create this week's content", href: '/content-calendar' };
  // the first three come from what is waiting; creating content always has a place, as the last of the four if the list is full
  const head = out.slice(0, Math.max(0, max - 1));
  if (!head.some((x) => x.href === create.href)) head.push(create);
  return head;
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
