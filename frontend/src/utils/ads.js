// The Ads workspace as plain functions (no React, no network). It only reshapes data the Meta and Google ad pages already fetch; nothing is invented, and a
// number that is not known stays null so the page says "not yet" instead of showing zero.
import { attentionItems } from './home';

export const AD_PLATFORMS = [{ key: 'meta', label: 'Meta' }, { key: 'google', label: 'Google' }];
export const platformFrom = (value) => { const v = Array.isArray(value) ? value[0] : value; return v === 'google' ? 'google' : 'meta'; };
export const platformLabel = (key) => (AD_PLATFORMS.find((p) => p.key === key) || AD_PLATFORMS[0]).label;
export const MANAGE_HREF = { meta: '/ads/campaigns?view=manage&platform=meta', google: '/ads/campaigns?view=manage&platform=google' };
// Create campaign IS the Drafts view: one form, one place to review. Older links to /ads/create land there too, with everything they carried (goal, plan, account, budget).
export const createHref = (platform) => `/ads/campaigns?view=drafts&platform=${platformFrom(platform)}`;
// "Build a draft from this plan": the Drafts form opens with the plan, its account, budget and goal filled in. The same for both platforms.
// What the builder form reads back. Anything missing or wrong is ignored.
export const prefillFromQuery = (query = {}) => {
  const one = (v) => (Array.isArray(v) ? v[0] : v);
  const num = (v) => { const n = Number(one(v)); return Number.isInteger(n) && n > 0 ? String(n) : ''; };
  const budget = Number(one(query.budget));
  return { planId: num(query.plan), adAccountId: num(query.account), budgetAmount: Number.isFinite(budget) && budget > 0 ? String(budget) : '', goal: typeof one(query.goal) === 'string' ? one(query.goal).slice(0, 1000) : '' };
};

export const planBuildHref = (platform, plan) => {
  const q = new URLSearchParams({ view: 'drafts', platform: platformFrom(platform), plan: String(plan.id) });
  if (plan.adAccountId) q.set('account', String(plan.adAccountId));
  if (Number(plan.budgetAmount) > 0) q.set('budget', String(plan.budgetAmount));
  if (plan.goalDescription) q.set('goal', String(plan.goalDescription).trim().slice(0, 1000));
  return `/ads/campaigns?${q.toString()}`;
};

const num = (v) => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
export const money = (value, currency) => {
  const n = num(value); if (n === null) return null;
  // An account whose currency is not known shows the plain number: calling it dollars would be a guess, and a wrong one for most of the world.
  try { return new Intl.NumberFormat('en-US', currency ? { style: 'currency', currency, maximumFractionDigits: n >= 100 ? 0 : 2 } : { maximumFractionDigits: n >= 100 ? 0 : 2 }).format(n); } catch (e) { return String(Math.round(n * 100) / 100); }
};
const count = (v) => { const n = num(v); return n === null ? null : new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(n); };

// ------------------------------------------------------------------ connection
// accounts: [{ status }] or null when not loaded. A revoked account is a problem; no accounts is just "not connected".
export const connection = (accounts) => {
  if (!Array.isArray(accounts)) return { state: 'unknown', connected: 0 };
  const connected = accounts.filter((a) => a && a.status === 'connected').length;
  const revoked = accounts.filter((a) => a && a.status === 'revoked').length;
  if (revoked > 0 && connected === 0) return { state: 'reconnect', connected, revoked };
  if (connected > 0) return { state: revoked > 0 ? 'partial' : 'connected', connected, revoked };
  return { state: 'none', connected: 0, revoked };
};
export const connectionText = (c, label) => ({
  connected: `${label} connected`, partial: `${label} connected - one account lost access`, reconnect: `${label} lost access - reconnect it`, none: `${label} is not connected`, unknown: '',
}[c.state]);

export const accountCurrency = (accounts) => { const a = (Array.isArray(accounts) ? accounts : []).find((x) => x && (x.currencyCode || x.currency)); return a ? (a.currencyCode || a.currency) : null; };

// ------------------------------------------------------------------ campaigns
const ACTIVE = /^(active|enabled|running)$/i;
export const isActive = (status) => ACTIVE.test(String(status || ''));

// One row shape for both platforms. `spend` is the last-30-days figure when the platform page already has it.
export const campaignRows = (platform, campaigns) => (Array.isArray(campaigns) ? campaigns : []).filter(Boolean).map((c) => {
  const insight = Array.isArray(c.insights) ? c.insights[0] : null;
  const currency = c.adAccount && (c.adAccount.currencyCode || c.adAccount.currency);
  return {
    id: c.id,
    name: c.name || c.metaCampaignId || c.googleCampaignId || `Campaign ${c.id}`,
    status: String(c.status || 'unknown'),
    detail: platform === 'google' ? (c.advertisingChannelType || '') : (c.objective || ''),
    budget: money(c.dailyBudget, currency),
    spend: insight ? money(insight.spend, currency) : null,
    conversions: insight ? count(insight.conversions) : null,
    active: isActive(c.status),
  };
}).sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));

export const campaignSummary = (rows) => {
  const active = rows.filter((r) => r.active).length;
  if (rows.length === 0) return 'No campaigns yet.';
  return `${rows.length} ${rows.length === 1 ? 'campaign' : 'campaigns'}, ${active} running.`;
};

// ------------------------------------------------------------------ numbers
// Meta: the dashboard summary the Meta page already shows. Google: totals of the 30-day insight on each campaign (Google has no separate summary).
export const googleTotals = (campaigns) => {
  let spend = 0; let clicks = 0; let conversions = 0; let withData = 0; let currency = null;
  for (const c of Array.isArray(campaigns) ? campaigns : []) {
    const i = Array.isArray(c && c.insights) ? c.insights[0] : null; if (!i) continue;
    withData += 1; spend += num(i.spend) || 0; clicks += num(i.clicks) || 0; conversions += num(i.conversions) || 0;
    currency = currency || (c.adAccount && (c.adAccount.currencyCode || c.adAccount.currency)) || null;
  }
  return withData === 0 ? null : { spend, clicks, conversions, currency, campaignsWithData: withData };
};

// Tiles for one platform; null when there is nothing measured yet.
export const platformTiles = (platform, { summary, campaigns, currency }) => {
  if (platform === 'meta') {
    const s = summary; if (!s || !(s.campaignsWithData > 0)) return null;
    return [
      { key: 'spend', label: 'Spend', value: money(s.spend, currency) },
      { key: 'revenue', label: 'Revenue', value: money(s.revenue, currency) },
      { key: 'roas', label: 'ROAS', value: num(s.roas) !== null ? `${num(s.roas).toFixed(2)}x` : null },
      { key: 'conversions', label: 'Conversions', value: count(s.conversions) },
    ];
  }
  const g = googleTotals(campaigns); if (!g) return null;
  return [
    { key: 'spend', label: 'Spend', value: money(g.spend, g.currency || currency) },
    { key: 'clicks', label: 'Clicks', value: count(g.clicks) },
    { key: 'conversions', label: 'Conversions', value: count(g.conversions) },
  ];
};

// ------------------------------------------------------------------ needs attention (ads only)
const ADS_KEYS = ['draftCampaignCount', 'googleDraftCampaignCount', 'pendingOptimizationCount', 'activeAnomalyCount', 'unanalyzedAdCount', 'unanalyzedGoogleAdCount', 'readyForDnaReport', 'readyForGoogleAdDnaReport'];
export const adsAttention = (attn, connections = {}) => {
  const only = {}; for (const k of ADS_KEYS) if (attn && attn[k]) only[k] = attn[k];
  const problems = [];
  if (connections.meta && connections.meta.state === 'reconnect') problems.push({ key: 'meta-reconnect', kind: 'flag', label: 'Meta lost access to your ad account', href: '/ads/campaigns?view=manage&platform=meta', cta: 'Reconnect' });
  if (connections.google && connections.google.state === 'reconnect') problems.push({ key: 'google-reconnect', kind: 'flag', label: 'Google Ads lost access to your ad account', href: '/ads/campaigns?view=manage&platform=google', cta: 'Reconnect' });
  return [...problems, ...attentionItems(only, {})];
};

// ------------------------------------------------------------------ creative
// The tools for one platform, each with a line saying whether there is something to do. Counts come from the same needs-attention data Home uses.
export const creativeCards = (platform, attn = {}) => {
  const a = attn || {};
  if (platform === 'google') {
    return [
      { key: 'google-copy', title: 'Ad copy intelligence', href: '/ads/creative?view=analysis&platform=google', body: 'What your Google ad headlines and descriptions are doing, and what to write next.',
        note: a.unanalyzedGoogleAdCount ? `${a.unanalyzedGoogleAdCount} ${a.unanalyzedGoogleAdCount === 1 ? 'ad is' : 'ads are'} ready to analyze` : (a.readyForGoogleAdDnaReport ? 'Enough data for a DNA report' : null) },
    ];
  }
  return [
    { key: 'meta-intel', title: 'Creative intelligence', href: '/ads/creative?view=analysis&platform=meta', body: 'Which of your Meta ads work, and why.', note: a.unanalyzedAdCount ? `${a.unanalyzedAdCount} ${a.unanalyzedAdCount === 1 ? 'ad is' : 'ads are'} ready to analyze` : null },
    { key: 'meta-dna', title: 'Creative DNA', href: '/ads/creative?view=dna&platform=meta', body: 'The patterns behind your best-performing ads.', note: a.readyForDnaReport ? 'Enough data for a report' : null },
    { key: 'meta-copy', title: 'Ad copy', href: '/ads/creative?view=copy&platform=meta', body: 'Write ad copy for a campaign.', note: null },
  ];
};

// ------------------------------------------------------------------ insights
export const anomaliesFor = (platform, anomalies) => (Array.isArray(anomalies) ? anomalies : []).filter((x) => x && (platform === 'google' ? x.platform === 'google' : x.platform !== 'google'));
export const SEVERITY_RANK = { high: 0, critical: 0, medium: 1, warning: 1, low: 2, info: 2 };
export const topAnomalies = (list, n = 3) => list.slice().sort((x, y) => (SEVERITY_RANK[x.severity] ?? 3) - (SEVERITY_RANK[y.severity] ?? 3)).slice(0, n);

// ------------------------------------------------------------------ ad account pickers
// One readable, UNIQUE label per ad account for a dropdown. An account with no name shows its number, and two accounts with the same name show their numbers too,
// so choosing one never lands on another and a chosen account always shows as chosen (the label used for the options is the same one used for the value).
export const accountPicker = (accounts, idOf, selectedId) => {
  const list = Array.isArray(accounts) ? accounts : [];
  const base = list.map((a) => String(a.name || (idOf && idOf(a)) || `Account ${a.id}`));
  const labels = list.map((a, i) => (base.filter((b) => b === base[i]).length > 1 ? `${base[i]} (${(idOf && idOf(a)) || a.id})` : base[i]));
  const chosen = list.findIndex((a) => String(a.id) === String(selectedId));
  return { options: labels, value: chosen >= 0 ? labels[chosen] : '', idFor: (label) => { const i = labels.indexOf(label); return i >= 0 ? String(list[i].id) : ''; } };
};
