// The Analytics workspace as plain functions. Every figure is one the existing Marketing Dashboard, Content DNA, Weekly Reports, Marketing Audit and persona
// endpoints already return; nothing is estimated here, and a figure that is not known stays null so the page says "not yet" instead of showing zero.
import { topInsights } from './insights';

const num = (v) => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const fmt = (n, d = 0) => new Intl.NumberFormat('en-US', { maximumFractionDigits: d }).format(n);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const day = (v) => { const d = new Date(v || ''); return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); };
const sentence = (t, max = 220) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); if (!s) return ''; const m = s.match(/^.*?[.!?](?=\s|$)/); const one = m ? m[0] : s; return one.length > max ? `${one.slice(0, max - 1).trimEnd()}…` : one; };

// ------------------------------------------------------------------ the sections, in the order the tab bar shows them
export const SECTION_LINKS = [
  { key: 'content', label: 'Content', href: '/analytics/content', body: 'How your posts performed.' },
  { key: 'ads', label: 'Ads', href: '/analytics/ads', body: 'Meta and Google side by side.' },
  { key: 'audience', label: 'Audience', href: '/analytics/audience', body: 'Who you reach and how they respond.' },
  { key: 'reports', label: 'Reports', href: '/analytics/reports', body: 'Weekly reports and audits.' },
];

// ------------------------------------------------------------------ metrics
const METRICS = {
  revenue: ['Revenue', (v) => fmt(v)], spend: ['Spend', (v) => fmt(v)], roas: ['ROAS', (v) => `${v.toFixed(2)}x`], cac: ['CAC', (v) => fmt(v)],
  leads: ['Leads', (v) => fmt(v)], conversionRate: ['Conversion rate', (v) => `${v.toFixed(2)}%`], organicGrowth: ['Organic growth', (v) => `${v >= 0 ? '+' : ''}${fmt(v)} followers`],
};
const tile = (key, d) => {
  const m = d && d[key]; const v = m ? num(m.value) : null; const [label, f] = METRICS[key];
  return { key, label, value: v === null ? null : f(v), source: (m && m.source) || null, note: (m && m.note) || null };
};
// A handful, not everything: the rest is one click away on the Marketing Dashboard.
export const overviewTiles = (d) => ['revenue', 'spend', 'roas', 'leads'].map((k) => tile(k, d));
export const adsTiles = (d) => ['spend', 'revenue', 'roas', 'cac', 'leads', 'conversionRate'].map((k) => tile(k, d));
export const hasAnyNumber = (tiles) => tiles.some((t) => t.value !== null);

// What needs a person on the overview, as counts with a place to go. Anything zero is left out.
export const attentionLinks = (d) => {
  const h = d && d.health; if (!h) return [];
  return [
    num(h.activeAnomalyCount) > 0 && { key: 'anomalies', label: plural(num(h.activeAnomalyCount), 'unusual change in your ads', 'unusual changes in your ads'), href: '/ads/insights' },
    num(h.pendingOptimizationCount) > 0 && { key: 'optimization', label: `${plural(num(h.pendingOptimizationCount), 'suggested change is', 'suggested changes are')} waiting for review`, href: '/ads/campaigns?view=optimization' },
  ].filter(Boolean);
};

// ------------------------------------------------------------------ content
export const contentSummary = (dna, posts) => {
  const loop = dna && dna.loop; const analysis = dna && dna.analysis;
  const measured = (Array.isArray(posts) ? posts : []).filter((p) => p && num(p.engagementRate) !== null);
  const top = measured.slice().sort((a, b) => num(b.engagementRate) - num(a.engagementRate)).slice(0, 5).map((p) => ({
    id: p.id, text: sentence(p.caption, 120) || '(no caption)', platform: p.platform || null, date: day(p.publishedAt),
    rate: `${p.rateLabel || 'Engagement rate'}: ${(num(p.engagementRate) * 100).toFixed(1)}%`, saves: num(p.saves), verdict: p.verdict ? String(p.verdict).toLowerCase() : null,
  }));
  return {
    headline: (dna && dna.headline) || null, statement: (loop && loop.statement) || null,
    verdicts: loop && loop.verdicts ? { better: num(loop.verdicts.better) || 0, similar: num(loop.verdicts.similar) || 0, worse: num(loop.verdicts.worse) || 0, finalPosts: num(loop.finalPosts) || 0 } : null,
    measuredCount: measured.length, postsCompared: analysis && num(analysis.postsCompared), top,
  };
};

// ------------------------------------------------------------------ audience
export const audienceSummary = ({ personas, dna, dashboard }) => {
  const list = (Array.isArray(personas) ? personas : []).filter((p) => p && p.name);
  const report = Array.isArray(dna) ? dna[0] : null;
  const growth = dashboard && dashboard.organicGrowth ? num(dashboard.organicGrowth.value) : null;
  return {
    personas: list.map((p) => ({ id: p.id, name: p.name, summary: sentence(p.description || p.summary || p.goals || '', 140) || null })).slice(0, 6), personaCount: list.length,
    winningAudience: report && report.winningAudience ? String(report.winningAudience) : null,
    growth: growth === null ? null : `${growth >= 0 ? '+' : ''}${fmt(growth)} followers in the last 30 days`, growthSource: (dashboard && dashboard.organicGrowth && dashboard.organicGrowth.source) || null,
  };
};

// ------------------------------------------------------------------ reports
export const reportsSummary = ({ weekly, audits }) => ({
  weekly: (Array.isArray(weekly) ? weekly : []).filter(Boolean).slice(0, 5).map((r) => ({ id: r.id, period: [day(r.periodStart), day(r.periodEnd)].filter(Boolean).join(' to ') || day(r.createdAt), happened: sentence(r.whatHappened), learned: sentence(r.whatWeLearned), next: sentence(r.whatToDoNext) })),
  audits: (Array.isArray(audits) ? audits : []).filter(Boolean).slice(0, 3).map((a) => ({ id: a.id, date: day(a.createdAt), score: num(a.overallScore) })),
});

// The weekly reports in full, as the report itself words them (four parts, empty parts left out). The latest is shown open; earlier ones are listed closed.
export const REPORT_PARTS = [['whatHappened', "Here's what happened"], ['why', "Here's why"], ['whatWeLearned', "Here's what we learned"], ['whatToDoNext', "Here's what to do next"]];
const reportCard = (r) => ({ id: r.id, period: [day(r.periodStart), day(r.periodEnd)].filter(Boolean).join(' to ') || day(r.createdAt) || 'Undated', headline: sentence(r.whatHappened), parts: REPORT_PARTS.map(([k, label]) => ({ key: k, label, text: String(r[k] || '').trim() })).filter((x) => x.text) });
export const weeklyReports = (reports, { earlier = 8 } = {}) => {
  const list = (Array.isArray(reports) ? reports : []).filter(Boolean);
  return { latest: list[0] ? reportCard(list[0]) : null, earlier: list.slice(1, 1 + earlier).map(reportCard) };
};

// ------------------------------------------------------------------ overview: what the AI found
export const aiFound = (data, n = 3) => topInsights(data, n);
