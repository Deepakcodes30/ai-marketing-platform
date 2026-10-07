// Search-term intelligence: the loop that starts AFTER launch.
//
//   AI keyword hypothesis -> launch -> REAL search terms -> conversions -> identify winners -> add keywords -> add negatives -> improve ad copy -> improve landing page
//
// Before launch the platform can only guess what people will search. After launch Google reports what they DID search, what each search cost, and what it
// converted. This module turns that into PROPOSALS - never into silent changes to a live campaign - and every proposal goes through the same checks the pre-launch
// engines apply:
//   - a proposed KEYWORD is vetted exactly like a generated one (text limits, goal-style phrases, job-seeker intent, ad-group intent) and must not be one that an
//     existing negative keyword would block;
//   - a proposed NEGATIVE goes through the negative-keyword engine, so one that would block the ad group's own keywords - or whose searches converted ANYWHERE in the
//     account - is never proposed;
//   - AD COPY and LANDING PAGE findings are advisory: they are raised only when the data supports them.
//
// Honest about its limits: Google does not disclose the search terms behind a large share of impressions and clicks, so the data is PARTIAL. Coverage is measured and
// reported for every ad group, and every threshold below is this app's own judgement - Google publishes none.

const crypto = require('crypto');
const { tokens, STOPWORDS, wouldBlock, buildCorpus, BASELINE_NEGATIVE_ENGINE, THRESHOLDS: NEG } = require('./googleNegativeKeywords.service');
const { vetKeyword } = require('./googleKeywords.service');
const { classifyIntent, INTENTS, chooseLandingPage } = require('./googleIntent.service');

const THRESHOLDS = {
  WASTE_MIN_CLICKS: NEG.WASTE_MIN_CLICKS, // the same bar the negative-keyword engine uses: enough clicks that "no conversions" isn't noise
  WINNER_MIN_CONVERSIONS: 2, // one conversion can be luck; two is a pattern worth acting on
  PROMISING_MIN_CONVERSIONS: 1,
  WINNER_MAX_CPA_VS_BASELINE: 1.5, // a converting term that costs far more than the ad group's usual conversion is not a "winner"
  LANDING_MIN_CLICKS: 30, // a landing page needs this many clicks and no conversion, while the ad group converts, before it is called weak
  LOW_COVERAGE: 0.4, // below this share of an ad group's clicks being visible in search terms, say so loudly
  MAX_PER_TYPE: 25,
};

const num = (v) => Number(v || 0);
const sha1 = (s) => crypto.createHash('sha1').update(String(s)).digest('hex');
const norm = (t) => String(t ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const round2 = (v) => Math.round(num(v) * 100) / 100;
const content = (text) => tokens(text).filter((t) => !STOPWORDS.has(t) && t.length >= 3);
const ALREADY_TARGETED = ['ADDED', 'ADDED_EXCLUDED', 'EXCLUDED'];

// ------------------------------------------------------------------ analysis

const adGroupBaseline = (ag) => {
  const p = ag.adPerformance || {};
  return { clicks: num(p.clicks), cost: num(p.cost), conversions: num(p.conversions), cpa: num(p.conversions) > 0 ? num(p.cost) / num(p.conversions) : null };
};

// What a search term is, judged on its own numbers against its ad group's usual cost per conversion.
const classifyTerm = (t, baselineCpa) => {
  const conv = num(t.conversions);
  const cost = num(t.cost);
  const cpa = conv > 0 ? cost / conv : null;
  if (conv >= THRESHOLDS.WINNER_MIN_CONVERSIONS && (baselineCpa == null || cpa <= baselineCpa * THRESHOLDS.WINNER_MAX_CPA_VS_BASELINE)) return 'WINNER';
  if (conv >= THRESHOLDS.PROMISING_MIN_CONVERSIONS) return 'PROMISING';
  if (num(t.clicks) >= THRESHOLDS.WASTE_MIN_CLICKS && cost > 0) return 'WASTE';
  return 'NEUTRAL';
};

const termEvidence = (t, ag, windowDays) => {
  const base = adGroupBaseline(ag);
  const conv = num(t.conversions);
  return {
    clicks: num(t.clicks),
    impressions: num(t.impressions),
    cost: round2(t.cost),
    conversions: round2(conv),
    conversionsValue: round2(t.conversionsValue),
    cpa: conv > 0 ? round2(num(t.cost) / conv) : null,
    convRate: num(t.clicks) > 0 ? round2((conv / num(t.clicks)) * 100) : null,
    adGroupCpa: base.cpa != null ? round2(base.cpa) : null,
    triggerKeywords: t.triggerKeywords || null,
    matchSources: t.matchSources || null,
    windowDays,
  };
};

// How much of the traffic can the search terms actually see? Google withholds many terms, so this is never 100%.
const coverage = (terms, adGroups) => {
  const per = {};
  let seen = 0;
  let total = 0;
  for (const [ref, ag] of adGroups) {
    const agClicks = adGroupBaseline(ag).clicks;
    const termClicks = terms.filter((t) => t.adGroupRef === ref).reduce((n, t) => n + num(t.clicks), 0);
    per[ref] = agClicks > 0 ? Math.min(1, termClicks / agClicks) : null;
    if (agClicks > 0) { seen += Math.min(termClicks, agClicks); total += agClicks; }
  }
  return { overall: total > 0 ? seen / total : null, perAdGroup: per };
};

const summarize = ({ terms, adGroups }) => {
  const counts = { WINNER: 0, PROMISING: 0, WASTE: 0, NEUTRAL: 0 };
  let wastedCost = 0;
  for (const t of terms) {
    const ag = adGroups.get(t.adGroupRef);
    if (!ag) continue;
    const c = classifyTerm(t, adGroupBaseline(ag).cpa);
    counts[c] += 1;
    if (c === 'WASTE') wastedCost += num(t.cost);
  }
  const cov = coverage(terms, adGroups);
  return { counts, wastedCost: round2(wastedCost), coverage: cov.overall, coveragePerAdGroup: cov.perAdGroup, lowCoverage: cov.overall != null && cov.overall < THRESHOLDS.LOW_COVERAGE, termsAnalyzed: terms.length };
};

// ----------------------------------------------------------------- proposals

const withheldEntry = (type, term, ag, reasons) => ({ type, text: term, adGroupRef: ag?.ref ?? null, adGroupName: ag?.name ?? null, reasons: Array.isArray(reasons) ? reasons : [reasons] });

// Everything the data supports proposing, plus everything it deliberately WITHHOLDS and why. Pure.
//   terms:     [{ term, adGroupRef, campaignRef, status, impressions, clicks, cost, conversions, conversionsValue, triggerKeywords, matchSources }]
//   adGroups:  Map(ref -> { ref, name, googleAdGroupId, campaignRef, intent|null, adsText:[], finalUrl, adPerformance:{clicks,cost,conversions},
//                           liveKeywords:[{text,matchType}], liveNegatives:[{text,matchType}], landing:[{url,clicks,conversions,cost}] })
//   ctx:       { businessText, intentCtx, landingCandidates, windowDays }
const buildProposals = ({ terms, adGroups, ctx }) => {
  const windowDays = ctx.windowDays || 30;
  const proposals = [];
  const withheld = [];
  const corpus = buildCorpus(ctx.businessText || '');
  const kwCtx = { corpus, smartBidding: true };

  // account-wide evidence for the negative engine: a term that converted in ANY ad group is never proposed as a negative
  const accountTerms = { windowDays, terms: aggregateAcrossAdGroups(terms) };

  const byGroup = new Map();
  for (const t of terms) {
    const ag = adGroups.get(t.adGroupRef);
    if (!ag) continue;
    if (!byGroup.has(t.adGroupRef)) byGroup.set(t.adGroupRef, []);
    byGroup.get(t.adGroupRef).push({ ...t, term: norm(t.term), class: classifyTerm(t, adGroupBaseline(ag).cpa) });
  }

  // EVERY ad group is analysed, not just those with visible search terms: a landing page is judged from the landing-page report, and Google withholds many
  // search terms - so an ad group can have a failing page and almost no visible terms.
  for (const [ref, ag] of adGroups) {
    const list = byGroup.get(ref) || [];
    const liveKeywords = ag.liveKeywords || [];
    const liveNegatives = (ag.liveNegatives || []).map((n) => ({ tokens: tokens(n.text), matchType: n.matchType === 'EXACT' ? 'EXACT' : n.matchType === 'BROAD' ? 'BROAD' : 'PHRASE' }));
    const blockedBy = (text) => liveNegatives.find((n) => wouldBlock(n, tokens(text)));

    // --- winners -> ADD_KEYWORD
    for (const t of list.filter((x) => x.class === 'WINNER' || x.class === 'PROMISING')) {
      if (ALREADY_TARGETED.includes(t.status)) continue; // already one of the ad group's keywords (or excluded) - nothing to add
      if (liveKeywords.some((k) => norm(k.text) === t.term)) { withheld.push(withheldEntry('ADD_KEYWORD', t.term, ag, 'Already a keyword in this ad group.')); continue; }
      const v = vetKeyword({ text: t.term, matchType: 'EXACT', source: 'search_terms' }, kwCtx);
      if (!v.keep) { withheld.push(withheldEntry('ADD_KEYWORD', t.term, ag, v.reasons)); continue; }
      if (blockedBy(v.text)) { withheld.push(withheldEntry('ADD_KEYWORD', t.term, ag, 'One of this ad group\'s negative keywords would block it - it could never show.')); continue; }
      const c = classifyIntent(v.text, ctx.intentCtx || {});
      const mismatch = ag.intent && c.basis !== 'default' && c.intent !== ag.intent;
      proposals.push({
        type: 'ADD_KEYWORD',
        adGroupRef: ref,
        campaignRef: ag.campaignRef,
        dedupeKey: sha1(`ADD_KEYWORD|${v.text}`),
        confidence: t.class === 'WINNER' ? 'high' : 'low',
        payload: { text: v.text, matchType: 'EXACT', intent: c.intent, intentBasis: c.basis, googleAdGroupId: ag.googleAdGroupId, adGroupName: ag.name },
        // Exact match: it adds the proven search without opening the ad group to everything similar. A person can widen it later.
        appliable: !mismatch,
        warnings: mismatch ? [`This is a "${INTENTS[c.intent].label}" search, but "${ag.name}" is for "${INTENTS[ag.intent].label}". It needs an ad group of its own intent - adding it here would mix two kinds of searcher under one ad and page.`] : [],
        evidence: { ...termEvidence(t, ag, windowDays), class: t.class },
      });
    }

    // --- waste -> ADD_NEGATIVE (through the negative-keyword engine)
    const waste = list.filter((x) => x.class === 'WASTE' && !ALREADY_TARGETED.includes(x.status));
    // A negative can only be judged safe against the ad group's REAL keywords. If those could not be read from Google, no negative is proposed at all.
    if (waste.length && ctx.liveTargetingKnown === false) {
      for (const t of waste) withheld.push(withheldEntry('ADD_NEGATIVE', t.term, ag, "This ad group's current keywords couldn't be read from Google, so it can't be checked that a negative wouldn't block one of them."));
    } else if (waste.length) {
      const result = BASELINE_NEGATIVE_ENGINE.evaluate({
        candidates: waste.map((t) => ({ term: t.term, matchType: 'EXACT', intent: 'OTHER', source: 'search_terms', reason: `${num(t.clicks)} clicks for ${round2(t.cost)} with no conversions in the last ${windowDays} days.` })),
        positiveKeywords: liveKeywords.map((k) => k.text),
        businessText: ctx.businessText || '',
        campaignText: (ag.adsText || []).join(' . '),
        searchTerms: accountTerms,
      });
      for (const e of result.rejected) withheld.push(withheldEntry('ADD_NEGATIVE', e.term, ag, e.reasons.map((r) => r.message)));
      for (const e of [...result.suggested, ...result.applied]) {
        const t = waste.find((x) => x.term === e.term);
        if (!t) continue;
        if (blockedBy(e.term)) continue; // already blocked by an existing negative
        proposals.push({
          type: 'ADD_NEGATIVE',
          adGroupRef: ref,
          campaignRef: ag.campaignRef,
          dedupeKey: sha1(`ADD_NEGATIVE|${e.term}`),
          confidence: num(t.clicks) >= THRESHOLDS.WASTE_MIN_CLICKS * 3 ? 'high' : 'medium',
          payload: { text: e.term, matchType: 'EXACT', googleAdGroupId: ag.googleAdGroupId, adGroupName: ag.name },
          appliable: true,
          warnings: [],
          evidence: { ...termEvidence(t, ag, windowDays), class: 'WASTE' },
        });
      }
    }

    // --- winners whose words the ads never use -> AD_COPY (gap)
    const adCorpus = buildCorpus((ag.adsText || []).join(' . '));
    // Only winners that would be ACCEPTABLE keywords steer the copy. A search withheld above - job-seeker intent, a goal-style phrase, junk - is not language the ads
    // should echo, however many times it converted.
    const winners = list.filter((x) => x.class === 'WINNER' && vetKeyword({ text: x.term, matchType: 'EXACT', source: 'search_terms' }, kwCtx).keep);
    const missing = new Map();
    for (const t of winners) for (const w of content(t.term)) if (!adCorpus.words.has(w)) missing.set(w, [...(missing.get(w) || []), t.term]);
    if (missing.size) {
      const words = [...missing.keys()].sort();
      proposals.push({
        type: 'AD_COPY',
        adGroupRef: ref,
        campaignRef: ag.campaignRef,
        dedupeKey: sha1(`AD_COPY|GAP|${words.join(',')}`),
        confidence: 'medium',
        payload: { kind: 'GAP', adGroupName: ag.name, missingWords: words, winningTerms: [...new Set([...missing.values()].flat())].slice(0, 10), suggestions: [] },
        appliable: false,
        warnings: [],
        evidence: { winners: winners.length, conversions: round2(winners.reduce((n, t) => n + num(t.conversions), 0)), windowDays },
      });
    }

    // --- a landing page that gets clicks but never converts, while the ad group does -> LANDING_PAGE (advisory)
    const base = adGroupBaseline(ag);
    const pages = [...(ag.landing || [])].sort((a, b) => num(b.clicks) - num(a.clicks));
    const current = pages[0];
    if (current && num(current.clicks) >= THRESHOLDS.LANDING_MIN_CLICKS && num(current.conversions) === 0 && base.conversions > 0) {
      const promising = list.filter((x) => x.class === 'WINNER' || x.class === 'PROMISING');
      const intent = ag.intent || (promising[0] ? classifyIntent(promising[0].term, ctx.intentCtx || {}).intent : 'COMMERCIAL');
      const pick = promising.length && ctx.landingCandidates?.length ? chooseLandingPage({ group: { intent, keywords: promising.map((t) => ({ text: t.term })) }, candidates: ctx.landingCandidates, defaultUrl: current.url }) : null;
      const better = pick && pick.matched && pick.url !== current.url ? pick : null;
      proposals.push({
        type: 'LANDING_PAGE',
        adGroupRef: ref,
        campaignRef: ag.campaignRef,
        dedupeKey: sha1(`LANDING_PAGE|${current.url}`),
        confidence: 'medium',
        payload: { adGroupName: ag.name, currentUrl: current.url, recommendedUrl: better?.url || null, reason: better?.reason || null },
        appliable: false,
        warnings: [],
        evidence: { clicks: num(current.clicks), cost: round2(current.cost), conversions: 0, adGroupConversions: round2(base.conversions), windowDays },
      });
    }
  }

  // strongest evidence first, capped per type
  const strength = (p) => num(p.evidence?.conversions) * 1000 + num(p.evidence?.cost);
  const capped = [];
  for (const type of ['ADD_KEYWORD', 'ADD_NEGATIVE', 'AD_COPY', 'LANDING_PAGE']) capped.push(...proposals.filter((p) => p.type === type).sort((a, b) => strength(b) - strength(a)).slice(0, THRESHOLDS.MAX_PER_TYPE));
  return { proposals: capped, withheld, summary: summarize({ terms, adGroups }) };
};

// The same search across every ad group, for the negative engine's "did this convert anywhere?" check.
const aggregateAcrossAdGroups = (terms) => {
  const by = new Map();
  for (const t of terms) {
    const key = norm(t.term);
    const e = by.get(key) || { term: key, impressions: 0, clicks: 0, cost: 0, conversions: 0 };
    e.impressions += num(t.impressions);
    e.clicks += num(t.clicks);
    e.cost += num(t.cost);
    e.conversions += num(t.conversions);
    by.set(key, e);
  }
  return [...by.values()];
};

module.exports = { THRESHOLDS, classifyTerm, coverage, summarize, buildProposals, termEvidence, adGroupBaseline, aggregateAcrossAdGroups };
