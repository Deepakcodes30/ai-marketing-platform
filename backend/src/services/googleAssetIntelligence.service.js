// Asset and ad intelligence from REAL per-ad and per-asset reporting.
//
// Honest about what these numbers are:
//   - Google's performance label (BEST / GOOD / LOW, or LEARNING / PENDING while it collects data) is Google's own relative rating of an asset inside an ad. It is
//     the primary signal; this module adds the real numbers beside it.
//   - Asset metrics are per ad-and-asset pairing and are NOT additive: one impression shows several assets at once, so summing across assets over-counts. They are for
//     comparing assets, never for totals.
//   - A "pattern" (e.g. headlines with numbers are rated BEST more often) is DESCRIPTIVE, not causal, and is reported only when both sides have enough rated assets.
//   - Ads in the same ad group compete for the same impressions, so a comparison INSIDE an ad group is the most trustworthy one.
// Every threshold is this app's own judgement.

const { tokens } = require('./googleNegativeKeywords.service');

const THRESHOLDS = {
  MIN_IMPRESSIONS_PER_AD: 500, // below this an ad's rates are mostly noise
  MIN_ASSET_IMPRESSIONS: 100, // a LOW label on an asset that barely ran is not worth acting on
  PATTERN_MIN_GROUP: 5, // rated assets needed on EACH side of a feature before comparing
  PATTERN_MIN_LIFT: 1.25, // the BEST-share has to differ by at least 25% (either way)
  LEADER_MIN_LIFT: 1.2, // an ad must beat the next best by 20% within its ad group to be called the leader
  LEADER_MIN_CONVERSIONS: 5, // conversion rate decides only with at least this many conversions in the ad group; otherwise click-through rate does
};
const RATED = ['BEST', 'GOOD', 'LOW'];
const num = (v) => Number(v || 0);
const norm = (t) => String(t ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const round2 = (v) => Math.round(num(v) * 100) / 100;
const CTA = new Set(['shop', 'buy', 'get', 'order', 'book', 'call', 'learn', 'discover', 'find', 'see', 'browse', 'start', 'try', 'save', 'explore', 'request', 'contact', 'join', 'claim', 'compare']);

// Deterministic features of a line of copy.
const assetFeatures = (text, { brandNames = [] } = {}) => {
  const t = String(text ?? '');
  const tk = tokens(t);
  const first = t.trim().split(/\s+/)[0]?.toLowerCase().replace(/[^a-z]/g, '');
  return {
    hasNumber: /\d/.test(t),
    hasPrice: /[$€£₹]|\b(price|(from|under|only) \d+|off|sale|discount|free shipping)\b/i.test(t),
    startsWithAction: CTA.has(first),
    isQuestion: /\?/.test(t),
    hasBrand: brandNames.some((b) => tokens(b).length > 0 && tokens(b).every((w) => tk.includes(w))),
    length: Array.from(t).length <= 15 ? 'short' : Array.from(t).length <= 25 ? 'medium' : 'long',
  };
};
const FEATURE_LABELS = { hasNumber: 'contain a number', hasPrice: 'mention price or an offer', startsWithAction: 'start with an action word', isQuestion: 'are phrased as a question', hasBrand: 'include the brand name' };

// The same line used in several ads, rolled up. Totals are NOT additive across assets - they describe how this line has fared where it ran.
const aggregateAssets = (rows) => {
  const by = new Map();
  for (const r of rows) {
    const key = `${r.fieldType}|${norm(r.text)}`;
    if (!r.text) continue;
    const e = by.get(key) || { fieldType: r.fieldType, text: r.text, ads: new Set(), adGroups: new Set(), labels: { BEST: 0, GOOD: 0, LOW: 0, LEARNING: 0, OTHER: 0 }, impressions: 0, clicks: 0, cost: 0, conversions: 0, conversionsValue: 0, pinned: false };
    e.ads.add(r.googleAdRef);
    if (r.adGroupRef != null) e.adGroups.add(r.adGroupRef);
    const label = RATED.includes(r.performanceLabel) ? r.performanceLabel : r.performanceLabel === 'LEARNING' || r.performanceLabel === 'PENDING' ? 'LEARNING' : 'OTHER';
    e.labels[label] += 1;
    e.impressions += num(r.impressions);
    e.clicks += num(r.clicks);
    e.cost += num(r.cost);
    e.conversions += num(r.conversions);
    e.conversionsValue += num(r.conversionsValue);
    e.pinned = e.pinned || !!r.pinnedField;
    by.set(key, e);
  }
  return [...by.values()].map((e) => ({ ...e, ads: e.ads.size, adGroups: e.adGroups.size, cost: round2(e.cost), conversions: round2(e.conversions), conversionsValue: round2(e.conversionsValue), ctr: e.impressions > 0 ? round2((e.clicks / e.impressions) * 100) : null, convRate: e.clicks > 0 ? round2((e.conversions / e.clicks) * 100) : null }))
    .sort((a, b) => b.impressions - a.impressions);
};

// "Headlines with numbers are rated BEST more often" - but only when each side has enough rated assets, and always described as an association.
const featurePatterns = (rows, { brandNames = [] } = {}) => {
  const out = [];
  for (const fieldType of ['HEADLINE', 'DESCRIPTION']) {
    const rated = rows.filter((r) => r.fieldType === fieldType && RATED.includes(r.performanceLabel) && r.text);
    for (const feature of Object.keys(FEATURE_LABELS)) {
      const withF = rated.filter((r) => assetFeatures(r.text, { brandNames })[feature]);
      const without = rated.filter((r) => !assetFeatures(r.text, { brandNames })[feature]);
      if (withF.length < THRESHOLDS.PATTERN_MIN_GROUP || without.length < THRESHOLDS.PATTERN_MIN_GROUP) continue;
      const share = (list) => list.filter((r) => r.performanceLabel === 'BEST').length / list.length;
      const a = share(withF);
      const b = share(without);
      if (a === 0 && b === 0) continue;
      const lift = b > 0 ? a / b : Infinity;
      const direction = lift >= THRESHOLDS.PATTERN_MIN_LIFT ? 'more' : lift <= 1 / THRESHOLDS.PATTERN_MIN_LIFT ? 'less' : null;
      if (!direction) continue;
      out.push({ fieldType, feature, direction, label: `${fieldType === 'HEADLINE' ? 'Headlines' : 'Descriptions'} that ${FEATURE_LABELS[feature]}`, with: { n: withF.length, bestShare: round2(a * 100) }, without: { n: without.length, bestShare: round2(b * 100) }, lift: Number.isFinite(lift) ? round2(lift) : null });
    }
  }
  return out;
};
const PATTERN_CAVEAT = "These are associations in this account's data, not proof that a change in wording causes a change in results. Google rates each asset within its own ad.";

// Assets Google rates LOW that have actually run enough to mean something, grouped by ad group.
const lowPerformers = (rows) => {
  const by = new Map();
  for (const r of rows) {
    if (r.performanceLabel !== 'LOW' || !r.text || num(r.impressions) < THRESHOLDS.MIN_ASSET_IMPRESSIONS || r.enabled === false) continue;
    if (!by.has(r.adGroupRef)) by.set(r.adGroupRef, []);
    by.get(r.adGroupRef).push(r);
  }
  return by;
};
const bestAssets = (rows) => rows.filter((r) => r.performanceLabel === 'BEST' && r.text);

// ---------------------------------------------------------------------- ads

const adMetrics = (p) => {
  const impressions = num(p.impressions);
  const clicks = num(p.clicks);
  const cost = num(p.cost);
  const conv = num(p.conversions);
  return {
    impressions,
    clicks,
    cost: round2(cost),
    conversions: round2(conv),
    conversionsValue: round2(p.conversionsValue),
    ctr: impressions > 0 ? round2((clicks / impressions) * 100) : null,
    convRate: clicks > 0 ? round2((conv / clicks) * 100) : null,
    cpa: conv > 0 ? round2(cost / conv) : null,
    roas: cost > 0 && num(p.conversionsValue) > 0 ? round2(num(p.conversionsValue) / cost) : null,
    enoughData: impressions >= THRESHOLDS.MIN_IMPRESSIONS_PER_AD,
  };
};

// Which ad is actually winning INSIDE each ad group? Compared on conversion rate when the group has enough conversions, otherwise click-through rate - and only
// called when every ad has enough impressions and the leader clearly beats the next best. Otherwise: inconclusive, which is an honest answer.
const compareAdsWithinGroups = (ads) => {
  const groups = new Map();
  for (const a of ads) {
    if (!groups.has(a.adGroupRef)) groups.set(a.adGroupRef, { adGroupRef: a.adGroupRef, adGroupName: a.adGroupName, ads: [] });
    groups.get(a.adGroupRef).ads.push({ ...a, ...adMetrics(a) });
  }
  const out = [];
  for (const g of groups.values()) {
    if (g.ads.length < 2) continue;
    const enough = g.ads.filter((a) => a.enoughData);
    const totalConv = g.ads.reduce((n, a) => n + a.conversions, 0);
    const metric = totalConv >= THRESHOLDS.LEADER_MIN_CONVERSIONS ? 'convRate' : 'ctr';
    const verdict = { adGroupRef: g.adGroupRef, adGroupName: g.adGroupName, metric, ads: g.ads, leaderAdRef: null, note: null };
    if (enough.length < 2) verdict.note = `Not enough data yet - each ad needs ${THRESHOLDS.MIN_IMPRESSIONS_PER_AD}+ impressions to be compared.`;
    else {
      const ranked = [...enough].filter((a) => a[metric] != null).sort((x, y) => y[metric] - x[metric]);
      const [first, second] = ranked;
      if (first && second && second[metric] > 0 && first[metric] / second[metric] >= THRESHOLDS.LEADER_MIN_LIFT) {
        verdict.leaderAdRef = first.googleAdRef;
        verdict.note = `Leads on ${metric === 'convRate' ? 'conversion rate' : 'click-through rate'} (${first[metric]}% vs ${second[metric]}% for the next best).`;
      } else verdict.note = 'No clear leader - the ads perform too similarly to tell apart.';
    }
    out.push(verdict);
  }
  return out;
};

module.exports = { THRESHOLDS, RATED, PATTERN_CAVEAT, assetFeatures, aggregateAssets, featurePatterns, lowPerformers, bestAssets, adMetrics, compareAdsWithinGroups };
