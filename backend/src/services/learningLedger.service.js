// The learning ledger: what this business's REAL campaigns have shown worked and failed, with the evidence and how well it has held up - and the guidance built from it
// for the next campaign.
//
// Why a ledger and not just "the latest DNA report": a report holds only the latest winners, so it forgets, never says what FAILED, cannot tell whether last time's pattern
// held up, and the generator is told the pattern is "proven" when it is an association measured on a handful of ads. Here every learning is a claim with its evidence, and its
// STATUS is earned:
//   hypothesis  - seen once. May be offered as something worth testing, never as guidance.
//   supported   - seen once with a strong sample, or seen again in a later independent window.
//   confirmed   - seen again in two more independent windows, or followed in two campaigns that beat their baseline.
//   contradicted- the direction flipped and has not yet re-stabilised, or followed in campaigns that did worse. Never used.
//   retired     - not seen for 120 days. Never used.
//
// "Independent" matters: the data windows are the trailing 30 days, so a refresh tomorrow re-reads 29 of the same days. A new observation therefore counts ONLY if at least 30
// days have passed since the last one that counted - then its window starts after the previous one ended and no day is counted twice. (Calendar buckets would not guarantee this:
// a refresh on day 29 and another on day 31 can fall in different buckets yet share 28 days of data.) Refreshing the same data over and over can never inflate "replication".
//
// Everything here is deterministic. The AI never decides what was learned - it only USES the guidance to write the next campaign. Every claim is an association in this
// account's own data, not a proven cause, and the wording says so.

const crypto = require('crypto');
const { tokens, STOPWORDS, buildCorpus } = require('./googleNegativeKeywords.service');
const { vetKeyword } = require('./googleKeywords.service');

const THRESHOLDS = {
  WINNING: 1.2, // the same 20% bar the DNA reports use, applied in both directions
  STRONG_GROUP_SIZE: 5, // a group of this many ads is strong enough to be 'supported' from a single observation
  WORD_MIN_BASELINE_CLICKS: 200, // search words are judged against the account's overall conversion rate - which needs enough traffic to be meaningful
  WORD_MIN_BASELINE_CONVERSIONS: 10,
  WORD_MIN_CONVERSIONS: 3,
  WORD_MIN_CLICKS: 20,
  WORD_MIN_LIFT: 1.5, // a word must convert at 1.5x the account's usual rate
  WORD_FAIL_MIN_EXPECTED: 3, // zero conversions is only a failure if at least 3 were EXPECTED at the account's usual rate (otherwise zero is just luck)
  WORD_MIN_TERMS: 2, // seen across at least two different searches, so it is the word and not one search
  CONFIRM_REPLICATIONS: 2,
  RETIRE_AFTER_DAYS: 120,
  INDEPENDENT_WINDOW_DAYS: 30,
  CONTEXT_MAX: { steer: 6, avoid: 6, experiment: 2 },
};

const num = (v) => Number(v || 0);
const round = (v, d = 2) => Math.round(num(v) * 10 ** d) / 10 ** d;
const sha1 = (s) => crypto.createHash('sha1').update(String(s)).digest('hex');
const DAY = 864e5;

const dedupeKey = (o) => sha1([o.platform, o.source, o.dimension, String(o.value).toLowerCase()].join('|'));

// -------------------------------------------------------------- extraction

const GOOGLE_ATTR = {
  headlineTheme: (v) => `headline theme "${v}"`,
  descriptionAngle: (v) => `description angle "${v}"`,
  hasNumbers: (v) => (v === 'true' ? 'numbers in the copy' : 'no numbers in the copy'),
  hasPrice: (v) => (v === 'true' ? 'a price or offer in the copy' : 'no price or offer in the copy'),
  lengthCategory: (v) => `${v}-length headlines`,
};
const META_ATTR = {
  hook: (v) => `the hook "${v}"`, format: (v) => `the ${v} format`, audience: (v) => `the audience "${v}"`, ctaCategory: (v) => `the call to action "${v}"`,
  lengthCategory: (v) => `${v}-length copy`, emotion: (v) => `the emotion "${v}"`, funnelStage: (v) => `the ${v} funnel stage`, angle: (v) => `the message angle "${v}"`,
  offer: (v) => (v === 'none' ? 'no specific offer' : `the offer "${v}"`), placement: (v) => `the ${v} placement`,
};

// What each group of ads did against the account's own average. Winner or clear loser, from the same stats the DNA reports use. `names` labels the attributes.
const fromAttributeStats = ({ platform, source, computed, names, subject, metricsOrder }) => {
  const out = [];
  if (!computed?.sufficientData || !computed.stats) return out;
  const baselines = { roas: computed.overallRoas, convRate: computed.overallConvRate, ctr: computed.overallCtr };
  const metricLabel = { roas: 'return on ad spend', convRate: 'conversion rate', ctr: 'click-through rate' };
  const pickKey = { roas: 'avgRoas', convRate: 'avgConvRate', ctr: 'avgCtr' };
  for (const [attr, label] of Object.entries(names)) {
    const s = computed.stats[attr];
    if (!s) continue;
    const winnerValue = s.winner && typeof s.winner === 'object' ? s.winner.value : s.winner;
    for (const g of s.groups || []) {
      const metric = metricsOrder.find((m) => g[pickKey[m]] != null && num(baselines[m]) > 0);
      if (!metric) continue;
      const ratio = num(g[pickKey[metric]]) / num(baselines[metric]);
      const isWinner = String(g.value) === String(winnerValue);
      const isLoser = !isWinner && ratio <= 1 / THRESHOLDS.WINNING;
      if (!isWinner && !isLoser) continue;
      const kind = isWinner ? 'WORKED' : 'FAILED';
      const pct = Math.round(Math.abs(ratio - 1) * 100);
      out.push({
        platform, source, dimension: attr, value: String(g.value), kind,
        claim: `${subject} with ${label(String(g.value))} performed ${pct}% ${ratio >= 1 ? 'better' : 'worse'} than your average on ${metricLabel[metric]} (${g.count} ads).`,
        scope: { channel: platform },
        evidence: { n: g.count, metric, value: round(g[pickKey[metric]], 3), baseline: round(baselines[metric], 3), ratio: round(ratio), strength: g.count >= THRESHOLDS.STRONG_GROUP_SIZE ? 'strong' : 'normal' },
      });
    }
  }
  return out;
};

const fromGoogleDna = (computed) => fromAttributeStats({ platform: 'google', source: 'google_dna', computed, names: GOOGLE_ATTR, subject: 'Google ads', metricsOrder: ['roas', 'convRate', 'ctr'] });
const fromMetaDna = (computed) => fromAttributeStats({ platform: 'meta', source: 'meta_dna', computed, names: META_ATTR, subject: 'Meta ads', metricsOrder: ['roas', 'ctr'] });

// Which kinds of copy Google itself rates best (see googleAssetIntelligence.featurePatterns).
const fromAssetPatterns = (patterns) =>
  (patterns || []).map((p) => ({
    platform: 'google', source: 'google_asset_pattern', dimension: `${p.fieldType.toLowerCase()}_${p.feature}`, value: 'true',
    kind: p.direction === 'more' ? 'WORKED' : 'FAILED',
    claim: `${p.label} were rated BEST by Google ${p.with.bestShare}% of the time versus ${p.without.bestShare}% for the rest (${p.with.n} vs ${p.without.n} rated assets).`,
    scope: { channel: 'google' },
    evidence: { n: p.with.n + p.without.n, withShare: p.with.bestShare, withoutShare: p.without.bestShare, lift: p.lift, strength: Math.min(p.with.n, p.without.n) >= 10 ? 'strong' : 'normal' },
  }));

// Words that real searches show convert - or burn money. Judged against the account's OWN conversion rate: a word that merely appears everywhere (the product itself)
// converts at the average and says nothing; "zero conversions" only counts as a failure if several were expected.
const fromSearchWords = ({ terms, businessText = '', brandNames = [], competitorNames = [] }) => {
  const clicks = terms.reduce((n, t) => n + num(t.clicks), 0);
  const conversions = terms.reduce((n, t) => n + num(t.conversions), 0);
  if (clicks < THRESHOLDS.WORD_MIN_BASELINE_CLICKS || conversions < THRESHOLDS.WORD_MIN_BASELINE_CONVERSIONS) return { observations: [], reason: 'not enough search traffic yet to tell a good word from an ordinary one' };
  const overall = conversions / clicks;
  const skip = new Set([...brandNames, ...competitorNames].flatMap((n) => tokens(n)));
  const by = new Map();
  for (const t of terms) {
    for (const w of new Set(tokens(t.term).filter((x) => !STOPWORDS.has(x) && x.length >= 3 && !skip.has(x)))) {
      const e = by.get(w) || { clicks: 0, cost: 0, conversions: 0, terms: new Set() };
      e.clicks += num(t.clicks); e.cost += num(t.cost); e.conversions += num(t.conversions); e.terms.add(t.term);
      by.set(w, e);
    }
  }
  const corpus = buildCorpus(businessText);
  const out = [];
  for (const [word, e] of by) {
    if (e.terms.size < THRESHOLDS.WORD_MIN_TERMS) continue;
    const rate = e.conversions / e.clicks;
    const expected = e.clicks * overall;
    if (e.conversions >= THRESHOLDS.WORD_MIN_CONVERSIONS && e.clicks >= THRESHOLDS.WORD_MIN_CLICKS && rate >= overall * THRESHOLDS.WORD_MIN_LIFT) {
      // a word that would not be an acceptable keyword (job seekers, goal phrases) is not language to lean toward, however it converted
      if (!vetKeyword({ text: word, matchType: 'EXACT', source: 'search_terms' }, { corpus, smartBidding: true }).keep) continue;
      out.push({ platform: 'google', source: 'google_search_word', dimension: 'search_word', value: word, kind: 'WORKED',
        claim: `Searches containing "${word}" converted at ${round(rate * 100, 1)}% versus ${round(overall * 100, 1)}% overall (${round(e.conversions, 1)} conversions from ${e.terms.size} different searches).`,
        scope: { channel: 'google' }, evidence: { clicks: e.clicks, conversions: round(e.conversions), cost: round(e.cost), terms: e.terms.size, rate: round(rate * 100, 2), overallRate: round(overall * 100, 2), strength: e.conversions >= 8 ? 'strong' : 'normal' } });
    } else if (e.conversions === 0 && e.cost > 0 && expected >= THRESHOLDS.WORD_FAIL_MIN_EXPECTED) {
      out.push({ platform: 'google', source: 'google_search_word', dimension: 'search_word', value: word, kind: 'FAILED',
        claim: `Searches containing "${word}" got ${e.clicks} clicks - about ${round(expected, 1)} conversions would be expected at your usual rate - and none converted, across ${e.terms.size} different searches.`,
        scope: { channel: 'google' }, evidence: { clicks: e.clicks, conversions: 0, cost: round(e.cost), terms: e.terms.size, expected: round(expected), overallRate: round(overall * 100, 2), strength: expected >= 8 ? 'strong' : 'normal' } });
    }
  }
  return { observations: out, reason: null };
};

// ----------------------------------------------------------- evidence merging

const daysBetween = (a, b) => (new Date(a).getTime() - new Date(b).getTime()) / DAY;

// The status a learning has EARNED. Pure: depends only on its counters and dates.
const deriveStatus = (r, now = new Date()) => {
  if (r.lastObservedAt && daysBetween(now, r.lastObservedAt) > THRESHOLDS.RETIRE_AFTER_DAYS) return 'retired';
  if (num(r.worseCount) >= 2 && num(r.worseCount) > num(r.betterCount)) return 'contradicted';
  // the direction flipped and has not yet held for long enough in the new direction
  if (num(r.contradictions) >= 1 && num(r.replications) < THRESHOLDS.CONFIRM_REPLICATIONS) return 'contradicted';
  if (num(r.replications) >= THRESHOLDS.CONFIRM_REPLICATIONS || (num(r.betterCount) >= 2 && num(r.betterCount) > num(r.worseCount))) return 'confirmed';
  if (num(r.replications) >= 1 || r.evidence?.strength === 'strong') return 'supported';
  return 'hypothesis';
};

// Folds ONE observation into what is already known (or starts a new learning). `lastBasisKey` holds the moment the last COUNTED observation was made. Less than 30 days later the
// data window still overlaps it: the evidence is refreshed but nothing is counted twice. 30 or more days later it is an independent re-observation: the same direction
// REPLICATES; the opposite direction CONTRADICTS and restarts the streak.
const mergeObservation = (existing, obs, { now = new Date() } = {}) => {
  const stamp = new Date(now).toISOString();
  const base = { claim: obs.claim, scope: obs.scope, evidence: obs.evidence, lastObservedAt: now };
  if (!existing) {
    const row = { ...base, platform: obs.platform, source: obs.source, dimension: obs.dimension, value: String(obs.value), kind: obs.kind, dedupeKey: dedupeKey(obs), observations: 1, replications: 0, contradictions: 0, appliedCount: 0, betterCount: 0, worseCount: 0, lastBasisKey: stamp, firstObservedAt: now };
    return { ...row, status: deriveStatus(row, now), change: 'created' };
  }
  const independent = !existing.lastBasisKey || daysBetween(now, existing.lastBasisKey) >= THRESHOLDS.INDEPENDENT_WINDOW_DAYS;
  if (!independent) {
    const row = { ...existing, ...base, kind: obs.kind };
    return { ...row, status: deriveStatus(row, now), change: 'refreshed' };
  }
  const same = existing.kind === obs.kind;
  const row = {
    ...existing, ...base, kind: obs.kind, lastBasisKey: stamp, observations: num(existing.observations) + 1,
    replications: same ? num(existing.replications) + 1 : 0,
    contradictions: same ? num(existing.contradictions) : num(existing.contradictions) + 1,
  };
  return { ...row, status: deriveStatus(row, now), change: same ? 'replicated' : 'contradicted' };
};

// A campaign that FOLLOWED this learning was assessed. Better / worse counts are shared by every learning applied to that campaign, so they only move a status once there are two
// such campaigns - one result is never enough to confirm or condemn anything.
const applyAssessment = (row, verdict, now = new Date()) => {
  if (!['BETTER', 'WORSE', 'SIMILAR'].includes(verdict)) return row;
  const next = { ...row, appliedCount: num(row.appliedCount) + 1, betterCount: num(row.betterCount) + (verdict === 'BETTER' ? 1 : 0), worseCount: num(row.worseCount) + (verdict === 'WORSE' ? 1 : 0) };
  return { ...next, status: deriveStatus(next, now) };
};

// ------------------------------------------------------------------ guidance

const isTest = (l) => l.source === 'experiment';
// A controlled test is the strongest evidence this business has: it ranks above anything merely observed, whatever the sample.
const strengthRank = (l) => (isTest(l) ? 100 : 0) + (l.status === 'confirmed' ? 2 : 1) * 10 + (l.evidence?.strength === 'strong' ? 5 : 0) + Math.min(num(l.observations), 4);

const groupKey = (l) => [l.platform, String(l.dimension).toLowerCase(), String(l.value).toLowerCase()].join('|');

// Evidence is not equal. When a controlled test has settled a question (a usable test result for the same thing), anything merely OBSERVED about it is dropped from the guidance:
// if it disagreed with the test it would be wrong to offer, and if it agreed it is a duplicate. Unsettled questions are left to the observations as before.
const settledByTests = (learnings) => {
  const usable = (l) => l.status === 'supported' || l.status === 'confirmed';
  const settled = new Set(learnings.filter((l) => isTest(l) && usable(l)).map(groupKey));
  return (l) => isTest(l) || !settled.has(groupKey(l));
};

const provenance = (l) => (isTest(l) ? { source: 'experiment', experimentId: l.evidence?.experimentId || l.scope?.experimentId || null, claim: l.claim } : { source: l.source, claim: l.claim });

// Turns the ledger into the guidance a generator is given - and the exact list of what was used, so the campaign can record it. Contradicted and retired learnings are never used,
// and a hypothesis is offered only as "worth testing", never as guidance.
const buildLearningContext = (learnings, platform, { header } = {}) => {
  const mine = learnings.filter((l) => l.platform === platform);
  const keep = settledByTests(mine);
  const pick = (fn, cap) => mine.filter((l) => keep(l) && fn(l)).sort((a, b) => strengthRank(b) - strengthRank(a)).slice(0, cap);
  const usable = (l) => l.status === 'supported' || l.status === 'confirmed';
  const steer = pick((l) => usable(l) && l.kind === 'WORKED', THRESHOLDS.CONTEXT_MAX.steer);
  const avoid = pick((l) => usable(l) && l.kind === 'FAILED', THRESHOLDS.CONTEXT_MAX.avoid);
  const experiment = pick((l) => l.status === 'hypothesis' && l.kind === 'WORKED' && !isTest(l), THRESHOLDS.CONTEXT_MAX.experiment);
  const selections = [...steer.map((l) => ({ learning: l, mode: 'steer' })), ...avoid.map((l) => ({ learning: l, mode: 'avoid' })), ...experiment.map((l) => ({ learning: l, mode: 'experiment' }))];
  if (!selections.length) return { text: null, selections: [] };
  const line = (l) => `- ${isTest(l) ? '[controlled test] ' : ''}${l.claim}${l.status === 'confirmed' ? ' (seen again in later periods)' : ''}`;
  const anyTest = selections.some((s) => isTest(s.learning));
  const parts = [header || "What this business's own past campaigns show. Observed patterns are associations measured on its real ads and searches - not proven causes. Use them as reference points, not rules, and never invent claims to fit them:"];
  if (anyTest) parts.push('Items marked [controlled test] were measured in a controlled A/B test on this account (same audience, same budget, one change). That is the strongest evidence available here - give those the most weight, and never contradict them.');
  if (steer.length) parts.push(`Lean toward:\n${steer.map(line).join('\n')}`);
  if (avoid.length) parts.push(`Avoid or downplay (these underperformed):\n${avoid.map(line).join('\n')}`);
  if (experiment.length) parts.push(`Worth testing in one variation (seen only once, unproven):\n${experiment.map(line).join('\n')}`);
  return { text: parts.join('\n\n'), selections: selections.map((s) => ({ learningId: s.learning.id, mode: s.mode, status: s.learning.status, ...provenance(s.learning) })) };
};

// What is worth putting to a real test next: things seen once in the observed data that no controlled test has yet settled. A hypothesis from the ledger becomes an experiment
// idea; it is never presented as a finding.
const suggestExperiments = (learnings, platform, { limit = 5 } = {}) => {
  const mine = learnings.filter((l) => l.platform === platform);
  const tested = new Set(mine.filter(isTest).map(groupKey));
  const seen = new Set();
  return mine
    .filter((l) => !isTest(l) && l.kind === 'WORKED' && l.status === 'hypothesis' && !tested.has(groupKey(l)))
    .sort((a, b) => strengthRank(b) - strengthRank(a))
    .filter((l) => { const k = groupKey(l); if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, limit)
    .map((l) => ({ learningId: l.id, dimension: l.dimension, value: l.value, claim: l.claim, evidence: l.evidence || null, why: 'Seen once in this account\'s own results, so it is only a hypothesis. A controlled test would settle it.' }));
};

module.exports = { THRESHOLDS, dedupeKey, fromGoogleDna, fromMetaDna, fromAssetPatterns, fromSearchWords, deriveStatus, mergeObservation, applyAssessment, buildLearningContext, suggestExperiments };
