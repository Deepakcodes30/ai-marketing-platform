// BASELINE_NEGATIVE_ENGINE
//
// This replaces UNIVERSAL_NEGATIVE_KEYWORDS: a fixed list ("jobs", "careers", "course", "diy", "how to"...) appended to EVERY Search
// campaign. That list was never universal. It is a disaster for a course company ("course"), a recruitment firm ("jobs", "hiring"), a
// DIY brand ("diy", "how to") - the very searches they exist for. The old comment even called these terms safe "for virtually any
// commercial business". They are safe only for businesses that are not in that business.
//
// The rule now: NEVER block a keyword solely because it appears in a generic list. A term is only ever
//   - PROPOSED by the AI, with a reason, judged against this business (or discovered from this account's own wasted searches), then
//   - CHECKED by deterministic code that the AI cannot talk its way past:
//        * would it block one of this campaign's OWN keywords?
//        * does the business's own content use the word - or belong to the whole intent the word signals?
//        * did searches containing it already CONVERT in this account?
//        * is it a buying word (buy, price, quote...)?
//   - and then APPLIED only with evidence or clear context; otherwise SUGGESTED for a person to accept; or REJECTED with the reason shown.
//
// The asymmetry is deliberate: a missed negative costs a little wasted spend that the search-terms report will reveal; a wrong negative
// silently removes searches the business wants, and nobody sees what never ran. Every ambiguous call here resolves toward NOT blocking.
//
// Google matches negatives literally: broad = all the words in any order, phrase = the words together in order, exact = the whole query;
// and NONE of them match close variants (plurals, synonyms). The overlap check models exactly that.

const AppError = require('../errors/AppError');

// ------------------------------------------------------------------ lexicons
//
// These are NOT blocklists. `seeds` classify a candidate into an intent. `signals` are the words that, if they appear in the business's
// own content, mean the business itself serves that intent - which vetoes EVERY candidate in the category. Both include their variants
// explicitly, because the matching below is only plural-insensitive.
const INTENTS = {
  JOB_SEEKER: {
    label: 'job seekers',
    // Job seekers are the one intent that can be judged from context alone: unless the business is in employment, education or HR, a
    // search for jobs at a company is not a search for what it sells. Everything else needs evidence or a person's yes.
    contextSufficient: true,
    seeds: ['job', 'jobs', 'career', 'careers', 'hiring', 'employment', 'salary', 'salaries', 'resume', 'resumes', 'cv', 'internship', 'internships', 'vacancy', 'vacancies', 'apprenticeship'],
    signals: ['job', 'jobs', 'career', 'careers', 'hire', 'hires', 'hired', 'hiring', 'employ', 'employer', 'employers', 'employee', 'employees', 'employment', 'recruit', 'recruiter', 'recruiters', 'recruiting', 'recruitment', 'staffing', 'talent', 'placement', 'vacancy', 'vacancies', 'resume', 'resumes', 'cv', 'internship', 'internships', 'apprentice', 'apprenticeship', 'payroll', 'salary', 'salaries', 'workforce', 'hr', 'human resources', 'job board', 'headhunter', 'headhunting', 'freelancer', 'freelancers', 'coaching', 'career coach', 'training', 'education', 'school', 'university', 'college'],
  },
  LEARNER: {
    label: 'people who want to learn or do it themselves',
    contextSufficient: false,
    seeds: ['how to', 'tutorial', 'tutorials', 'diy', 'do it yourself', 'course', 'courses', 'lesson', 'lessons', 'learn', 'learning'],
    signals: ['course', 'courses', 'class', 'classes', 'training', 'trainer', 'tutorial', 'tutorials', 'learn', 'learning', 'learner', 'lesson', 'lessons', 'workshop', 'workshops', 'certification', 'certificate', 'bootcamp', 'academy', 'school', 'university', 'college', 'education', 'educational', 'teach', 'teacher', 'teaching', 'instructor', 'coaching', 'coach', 'mentor', 'mentoring', 'curriculum', 'webinar', 'masterclass', 'diy', 'do it yourself', 'kit', 'kits', 'craft', 'crafts', 'handmade', 'hobby', 'hobbyist', 'build your own', 'make your own', 'how to', 'how-to', 'guide', 'guides', 'e-learning', 'elearning', 'study', 'exam', 'tutoring', 'tutor'],
  },
  INFORMATIONAL: {
    label: 'people looking for information',
    contextSufficient: false,
    seeds: ['wikipedia', 'what is', 'definition', 'meaning', 'wiki'],
    signals: ['blog', 'news', 'magazine', 'encyclopedia', 'wiki', 'wikipedia', 'glossary', 'definition', 'research', 'journal', 'publisher', 'publication', 'explainer', 'article', 'articles', 'resource', 'resources', 'knowledge', 'information', 'directory', 'review', 'reviews', 'guide', 'guides', 'education', 'educational', 'course', 'courses', 'learn', 'learning', 'tutorial', 'tutorials', 'diy', 'how to', 'what is', 'training', 'school', 'university'],
  },
  FREE_SEEKER: {
    label: 'people looking for free or cheap options',
    contextSufficient: false,
    seeds: ['free', 'freebie', 'freebies', 'gratis'],
    signals: ['free', 'freebie', 'gratis', 'trial', 'trials', 'sample', 'samples', 'discount', 'discounts', 'cheap', 'cheaper', 'affordable', 'budget', 'low cost', 'low-cost', 'sale', 'offer', 'offers', 'deal', 'deals', 'coupon', 'coupons', 'promo', 'promotion', 'freemium', 'no cost', 'complimentary', 'giveaway', 'waive', 'waived'],
  },
  USED_OR_REPAIR: {
    label: 'people looking for used items or repairs',
    contextSufficient: false,
    seeds: ['used', 'second hand', 'secondhand', 'refurbished', 'repair', 'repairs', 'broken'],
    signals: ['used', 'second hand', 'secondhand', 'pre-owned', 'preowned', 'refurbished', 'renewed', 'repair', 'repairs', 'repairing', 'fix', 'fixing', 'maintenance', 'service', 'servicing', 'restore', 'restoration', 'resale', 'consignment', 'thrift', 'vintage', 'antique', 'antiques'],
  },
  COMPETITOR: { label: 'people searching for a competitor by name', contextSufficient: false, seeds: [], signals: [] },
  OTHER: { label: 'searches for something this business does not offer', contextSufficient: false, seeds: [], signals: [] },
};
const INTENT_KEYS = Object.keys(INTENTS);
const CLASSIFY_ORDER = ['JOB_SEEKER', 'LEARNER', 'INFORMATIONAL', 'FREE_SEEKER', 'USED_OR_REPAIR'];

// Words that mean someone is ready to buy. A negative made only of these would turn away exactly the people the campaign wants.
const BUYING_WORDS = ['buy', 'purchase', 'order', 'price', 'prices', 'pricing', 'cost', 'costs', 'quote', 'quotes', 'near me', 'nearby', 'shop', 'store', 'online', 'delivery', 'service', 'services', 'best', 'top', 'hire', 'booking', 'book', 'appointment', 'contact'];

const STOPWORDS = new Set(['a', 'an', 'the', 'of', 'to', 'for', 'in', 'on', 'at', 'and', 'or', 'is', 'are', 'what', 'how', 'do', 'does', 'i', 'my', 'me', 'you', 'your', 'with', 'from', 'by', 'it', 'can']);

const THRESHOLDS = {
  // This app's own conservative bar - Google publishes none. Clicks without a single conversion over the window, enough that the absence
  // of conversions is not just noise, before a pattern counts as wasted spend.
  WASTE_MIN_CLICKS: 10,
  WINDOW_DAYS: 90,
  MAX_DISCOVERED: 10,
  MAX_TERM_CHARS: 80,
  MAX_TERM_WORDS: 6,
  MAX_CANDIDATES: 40,
  MAX_APPLIED: 100,
  // "Your business doesn't mention X" only means something if the business has said enough to check. With a near-empty profile there is
  // nothing to find, so context alone proves nothing and the term is only suggested.
  MIN_CONTEXT_WORDS: 15,
};

// ------------------------------------------------------------- text handling

const singular = (w) => {
  if (w.length > 3 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 4 && /(ses|xes|zes|ches|shes)$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
};

const rawTokens = (text) =>
  String(text ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^[-']+|[-']+$/g, '').replace(/'s$/, ''))
    .filter(Boolean);
const tokens = (text) => rawTokens(text).map(singular);

// A text as a set of normalized words plus a space-padded string for phrase tests.
const buildCorpus = (...texts) => {
  const all = texts.flatMap((t) => tokens(t));
  return { words: new Set(all), padded: ` ${all.join(' ')} ` };
};
const hasPhrase = (corpus, phrase) => {
  const t = tokens(phrase);
  if (t.length === 0) return false;
  return t.length === 1 ? corpus.words.has(t[0]) : corpus.padded.includes(` ${t.join(' ')} `);
};

const contentTokens = (termTokens) => termTokens.filter((t) => !STOPWORDS.has(t));

// Would this negative block a search that is exactly `searchTokens`? Modeled on Google's literal rules: exact = the whole query, phrase =
// contiguous and in order, broad = all the words in any order. Compared plural-insensitively - stricter than Google, which does not match
// plurals - so it can only veto MORE, never less.
const wouldBlock = (neg, searchTokens) => {
  const n = neg.tokens;
  if (n.length === 0 || searchTokens.length === 0) return false;
  if (neg.matchType === 'EXACT') return n.length === searchTokens.length && n.every((t, i) => t === searchTokens[i]);
  if (neg.matchType === 'BROAD') return n.every((t) => searchTokens.includes(t));
  for (let i = 0; i + n.length <= searchTokens.length; i++) if (n.every((t, j) => searchTokens[i + j] === t)) return true;
  return false;
};

// ------------------------------------------------------------ the business

// The business's OWN words - not its competitors', whose names would trip false vetoes. (Over-vetoing is the safe direction, but a
// competitor named "Hired" shouldn't stop a plumber from excluding job seekers.)
const businessSelfText = (context) => {
  if (!context) return '';
  const { organization: o, brandProfile: b, products = [], latestImport } = context;
  const parts = [];
  if (o) parts.push(o.name, o.industry, o.businessType, o.description, o.targetMarket);
  if (b) parts.push(b.name, b.description, b.mission, b.vision, ...(b.values || []), b.targetCustomer, b.positioning, b.usp, typeof b.products === 'string' ? b.products : '');
  for (const p of products) parts.push(p.name, p.category, p.usp);
  // The saved website import is unverified (nobody has approved it). It is only used here as extra words that make a negative keyword
  // MORE likely to be vetoed - never as a fact told to the AI - so a wrong scrape can only make this check more careful.
  const d = latestImport?.extractedData;
  if (d) parts.push(d.brandMessaging, ...(d.existingMarketingCopy || []), ...(d.faqs || []).map((f) => f.question), ...(d.customerPromises || []));
  return parts.filter((x) => typeof x === 'string' && x.trim()).join(' . ');
};

const urlText = (url) => {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, '').replace(/\.[a-z]{2,}$/i, '')} ${u.pathname}`.replace(/[-_/.]+/g, ' ');
  } catch (err) {
    return '';
  }
};

// ---------------------------------------------------------------- search terms

const dateOnly = (d) => d.toISOString().slice(0, 10);

// This account's real searches that triggered ads, over the last 90 days. `post(body)` runs a GAQL query and resolves to the body.
// Only the term and its metrics are selected - adding SEGMENTS to this report silently changes which rows come back (Google's own advice) -
// and rows are aggregated per term here, since a term appears once per ad group. Terms already excluded are skipped. Null when unreadable.
// (search_term_view covers Search campaigns; it has no data for Performance Max.)
const fetchSearchTerms = async (post, now = new Date()) => {
  const to = dateOnly(now);
  const from = dateOnly(new Date(now.getTime() - THRESHOLDS.WINDOW_DAYS * 864e5));
  try {
    const body = await post({
      query: `SELECT search_term_view.search_term, search_term_view.status, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions FROM search_term_view WHERE segments.date BETWEEN '${from}' AND '${to}' AND metrics.clicks >= 1 ORDER BY metrics.cost_micros DESC LIMIT 2000`,
    });
    const byTerm = new Map();
    for (const row of body.results || []) {
      const status = row.searchTermView?.status;
      if (status === 'EXCLUDED' || status === 'ADDED_EXCLUDED') continue;
      const term = String(row.searchTermView?.searchTerm || '').trim().toLowerCase();
      if (!term) continue;
      const t = byTerm.get(term) || { term, impressions: 0, clicks: 0, cost: 0, conversions: 0 };
      t.impressions += Number(row.metrics?.impressions || 0);
      t.clicks += Number(row.metrics?.clicks || 0);
      t.cost += Number(row.metrics?.costMicros || 0) / 1e6;
      t.conversions += Number(row.metrics?.conversions || 0);
      byTerm.set(term, t);
    }
    return { terms: [...byTerm.values()], windowDays: THRESHOLDS.WINDOW_DAYS };
  } catch (err) {
    return null;
  }
};

// What would blocking this term cost or save, judged on the account's real searches?
const evidenceFor = (neg, searchTerms) => {
  if (!searchTerms) return null;
  const matches = searchTerms.terms.filter((s) => wouldBlock(neg, tokens(s.term)));
  const sum = (k) => matches.reduce((a, s) => a + s[k], 0);
  return {
    matchingSearchTerms: matches.length,
    clicks: sum('clicks'),
    cost: Math.round(sum('cost') * 100) / 100,
    conversions: Math.round(sum('conversions') * 100) / 100,
    convertedExample: matches.filter((s) => s.conversions > 0).sort((a, b) => b.conversions - a.conversions)[0]?.term || null,
    windowDays: searchTerms.windowDays,
  };
};

// Wasted spend the account has actually paid for, as candidates: the narrowest possible negative (the exact search), never a word.
const discoverWasteCandidates = (searchTerms) =>
  (searchTerms?.terms || [])
    .filter((s) => s.clicks >= THRESHOLDS.WASTE_MIN_CLICKS && s.conversions === 0 && s.cost > 0)
    .sort((a, b) => b.cost - a.cost)
    .slice(0, THRESHOLDS.MAX_DISCOVERED)
    .map((s) => ({
      term: s.term,
      matchType: 'EXACT',
      intent: 'OTHER',
      source: 'search_terms',
      reason: `This exact search got ${s.clicks} clicks for ${s.cost.toFixed(2)} spent over the last ${searchTerms.windowDays} days with no conversions.`,
    }));

// ------------------------------------------------------------------ the gate

const classify = (termTokens, aiIntent) => {
  for (const key of CLASSIFY_ORDER) {
    const seeds = INTENTS[key].seeds.map((s) => tokens(s));
    if (seeds.some((seed) => seed.length && wouldBlock({ tokens: seed, matchType: 'PHRASE' }, termTokens))) return key;
  }
  return INTENTS[aiIntent] ? aiIntent : 'OTHER';
};

const matchedSignal = (intentKey, corpus) => INTENTS[intentKey].signals.find((s) => hasPhrase(corpus, s)) || null;

const normalizeCandidate = (c) => {
  const term = String(c?.term ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  const matchType = c?.matchType === 'EXACT' ? 'EXACT' : 'PHRASE'; // broad negatives block far more than they appear to; phrase is the widest allowed
  return { term, matchType, intent: c?.intent, reason: typeof c?.reason === 'string' ? c.reason.trim().slice(0, 300) : '', source: c?.source || 'ai' };
};

const hygieneProblem = (n, t) => {
  if (n.term.length < 2) return 'too short to be a keyword';
  if (n.term.length > THRESHOLDS.MAX_TERM_CHARS) return `longer than ${THRESHOLDS.MAX_TERM_CHARS} characters`;
  if (/[^\p{L}\p{N}\s'-]/u.test(n.term)) return 'contains characters that are not allowed in a keyword';
  if (t.length === 0 || t.length > THRESHOLDS.MAX_TERM_WORDS) return `not between 1 and ${THRESHOLDS.MAX_TERM_WORDS} words`;
  if (contentTokens(t).length === 0 && !INTENTS.INFORMATIONAL.seeds.concat(INTENTS.LEARNER.seeds).some((s) => tokens(s).join(' ') === t.join(' '))) return 'made only of filler words';
  return null;
};

// Every veto that applies, with a plain explanation. `ctx`: { corpus, keywords:[{text, tokens}], searchTerms }.
const vetoes = (n, t, intentKey, ev, ctx) => {
  const found = [];
  const content = contentTokens(t);
  const neg = { tokens: t, matchType: n.matchType };

  // buying intent
  const buying = BUYING_WORDS.map((w) => tokens(w));
  if (content.length > 0 && content.every((c) => buying.some((b) => b.includes(c)))) {
    found.push({ code: 'BUYING_INTENT', message: `"${n.term}" is a word people use when they are ready to buy - blocking it would turn away the customers this campaign is for.` });
  }
  // blocks the campaign's own keyword
  const hit = ctx.keywords.find((k) => wouldBlock(neg, k.tokens));
  if (hit) found.push({ code: 'BLOCKS_OWN_KEYWORD', message: `As a ${n.matchType.toLowerCase()} negative it would block your own keyword "${hit.text}".` });
  // already converted
  if (ev && ev.conversions > 0) {
    found.push({ code: 'CONVERTED', message: `Searches containing it already converted ${ev.conversions} time${ev.conversions === 1 ? '' : 's'} in your account${ev.convertedExample ? ` (for example "${ev.convertedExample}")` : ''} - blocking it would cut off real customers.` });
  }
  // the business itself uses the word
  if (content.length > 0 && content.every((c) => ctx.corpus.words.has(c))) {
    found.push({ code: 'BUSINESS_USES_TERM', message: `Your own business content uses ${content.map((c) => `"${c}"`).join(' and ')} - this is part of what you offer, not noise.` });
  } else if (content.length === 0 && hasPhrase(ctx.corpus, n.term)) {
    found.push({ code: 'BUSINESS_USES_TERM', message: `Your own content uses the phrase "${n.term}".` });
  }
  // the business belongs to the whole intent
  if (intentKey !== 'OTHER' && intentKey !== 'COMPETITOR') {
    const signal = matchedSignal(intentKey, ctx.corpus);
    if (signal) found.push({ code: 'INTENT_IS_YOURS', message: `Your business content mentions "${signal}", so ${INTENTS[intentKey].label} are likely part of your market - none of that kind of term is added.` });
  }
  return found;
};

const WASTE = (ev) => !!ev && ev.clicks >= THRESHOLDS.WASTE_MIN_CLICKS && ev.conversions === 0 && ev.cost > 0;

// The plural/singular twin of a single plain word. Negatives never match close variants, so "jobs" does not block "job".
const twinOf = (term) => {
  if (!/^[a-z]{3,}$/.test(term)) return null;
  const sing = singular(term);
  if (sing !== term) return sing; // jobs -> job, careers -> career
  // No safe regular plural for these endings (class, tax, city, watch, wish) - better no twin than a wrong word.
  if (/(s|x|z|y)$/.test(term) || /(ch|sh)$/.test(term)) return null;
  return `${term}s`; // job -> jobs
};

// Judges every candidate. Returns { applied, suggested, rejected }:
//   applied    - passed every veto AND has evidence (wasted spend in this account) or is a context-sufficient intent the business is clearly outside
//   suggested  - passed every veto, but only a person can say yes (no evidence of waste)
//   rejected   - vetoed, with every reason
// Nothing is applied because of a list: a candidate has to be proposed, explained, and survive the gate.
const evaluate = ({ candidates, positiveKeywords = [], businessText = '', campaignText = '', searchTerms = null }) => {
  const corpus = buildCorpus(businessText, campaignText, ...positiveKeywords);
  const keywords = positiveKeywords.map((text) => ({ text, tokens: tokens(text) })).filter((k) => k.tokens.length);
  const ctx = { corpus, keywords, searchTerms };
  const knowsEnough = tokens(businessText).length >= THRESHOLDS.MIN_CONTEXT_WORDS;
  const seen = new Set();
  const applied = [];
  const suggested = [];
  const rejected = [];

  for (const raw of (candidates || []).slice(0, THRESHOLDS.MAX_CANDIDATES)) {
    const n = normalizeCandidate(raw);
    const t = tokens(n.term);
    // Deduplicated by LITERAL text: Google treats "job" and "jobs" as two separate negatives (it never matches close variants), so they are
    // two candidates - judged identically, since the checks are plural-insensitive.
    const key = `${n.term}|${n.matchType}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const problem = hygieneProblem(n, t);
    if (problem) {
      rejected.push({ term: n.term, matchType: n.matchType, category: 'OTHER', source: n.source, reason: n.reason, reasons: [{ code: 'INVALID', message: `Not a usable negative keyword: ${problem}.` }], evidence: null });
      continue;
    }
    const intentKey = classify(t, n.intent);
    const neg = { tokens: t, matchType: n.matchType };
    const ev = evidenceFor(neg, searchTerms);
    const found = vetoes(n, t, intentKey, ev, ctx);
    const entry = { term: n.term, matchType: n.matchType, category: intentKey, categoryLabel: INTENTS[intentKey].label, source: n.source, reason: n.reason, evidence: ev };

    if (found.length) {
      rejected.push({ ...entry, reasons: found });
      continue;
    }
    const waste = WASTE(ev);
    const trusted = n.source === 'ai' || n.source === 'legacy';
    if (trusted && (waste || (INTENTS[intentKey].contextSufficient && knowsEnough))) {
      applied.push({
        ...entry,
        basis: waste ? 'evidence' : 'context',
        why: waste
          ? `Searches containing it got ${ev.clicks} clicks for ${ev.cost.toFixed(2)} with no conversions in the last ${ev.windowDays} days.`
          : `Your business content doesn't mention anything to do with ${INTENTS[intentKey].label}, so those searches are unlikely to be for you.`,
      });
    } else {
      suggested.push({
        ...entry,
        why: waste
          ? `Searches containing it got ${ev.clicks} clicks for ${ev.cost.toFixed(2)} with no conversions - but it needs your yes: it comes from searches across your account, not from this campaign.`
          : INTENTS[intentKey].contextSufficient && !knowsEnough
            ? 'Not enough about your business is known to judge this safely (add more to your business profile), so it is only a suggestion.'
            : 'Nothing in your account shows this is wasting money, so it is only a suggestion - add it if you know these searches are not for you.',
      });
    }
  }

  // single plain words get their plural/singular twin (negatives don't match close variants) - same gate, same outcome
  // (compared by LITERAL text: the candidate dedupe above is plural-normalized, so "jobs" and "job" share a key - checking it here would
  // always decide a twin was "already seen")
  const twins = [];
  const literal = new Set(applied.map((a) => `${a.term}|${a.matchType}`));
  for (const a of applied) {
    if (a.term.split(' ').length !== 1) continue;
    const twin = twinOf(a.term);
    if (!twin || literal.has(`${twin}|${a.matchType}`)) continue;
    literal.add(`${twin}|${a.matchType}`);
    twins.push({ ...a, term: twin, source: 'variant', variantOf: a.term, reason: `The singular/plural form of "${a.term}" - Google doesn't match close variants of a negative keyword.` });
  }
  applied.push(...twins);

  return { applied: applied.slice(0, THRESHOLDS.MAX_APPLIED), suggested, rejected };
};

// ------------------------------------------------------------- the whole plan

// Assembles and judges everything for one Search draft. Candidates come from the AI's reasoned proposals and from this account's own wasted
// searches. `legacyTerms` is for drafts from before the engine: their stored terms are re-judged, not trusted.
const buildPlan = ({ aiCandidates = [], legacyTerms = [], positiveKeywords, businessText, campaignText, searchTerms }) => {
  const candidates = [
    ...aiCandidates.map((c) => ({ ...c, source: 'ai' })),
    ...legacyTerms.map((term) => ({ term, intent: 'OTHER', reason: 'Carried over from a draft made before negative keywords were checked against the business.', source: 'legacy' })),
    ...discoverWasteCandidates(searchTerms),
  ];
  const result = evaluate({ candidates, positiveKeywords, businessText, campaignText, searchTerms });
  return {
    engine: 'baseline-negative-engine-v1',
    evaluatedAt: new Date().toISOString(),
    searchTermsAnalyzed: searchTerms ? searchTerms.terms.length : null,
    windowDays: searchTerms ? searchTerms.windowDays : null,
    ...result,
  };
};

// The terms that actually get created on Google, with their match types.
const appliedTerms = (plan) => [...new Set((plan?.applied || []).map((e) => e.term))];

// ------------------------------------------------------------ editing a plan

const sameTerm = (a, b) => tokens(a.term).join(' ') === tokens(b).join(' ');

// A person moves a SUGGESTED term into the applied list. It is re-judged against the campaign's own keywords first: a negative that would
// block the campaign's own keyword is a contradiction and can never be applied. The softer concerns (the business uses the word, searches
// converted) were already weighed to get it into "suggested"; a rejected term needs addTerm with acknowledgement.
const applySuggested = ({ plan, term, positiveKeywords }) => {
  const entry = (plan.suggested || []).find((e) => sameTerm(e, term));
  if (!entry) throw new AppError(`"${term}" isn't one of the suggested negative keywords.`, 400, 'VALIDATION_ERROR');
  const t = tokens(entry.term);
  const hit = positiveKeywords.map((text) => ({ text, tokens: tokens(text) })).find((k) => wouldBlock({ tokens: t, matchType: entry.matchType }, k.tokens));
  if (hit) throw new AppError(`"${entry.term}" would block your own keyword "${hit.text}" - it can't be added.`, 400, 'VALIDATION_ERROR');
  return { ...plan, suggested: plan.suggested.filter((e) => e !== entry), applied: [...plan.applied, { ...entry, basis: 'person', why: 'Added by you.' }] };
};

// A person takes an applied term out. It moves to "suggested" so it can be brought back.
const unapplyTerm = ({ plan, term }) => {
  const entries = (plan.applied || []).filter((e) => sameTerm(e, term) || (e.variantOf && tokens(e.variantOf).join(' ') === tokens(term).join(' ')));
  if (!entries.length) throw new AppError(`"${term}" isn't one of the applied negative keywords.`, 400, 'VALIDATION_ERROR');
  const parentTerm = entries.find((e) => !e.variantOf)?.term;
  const removed = (plan.applied || []).filter((e) => !(entries.includes(e) || (parentTerm && e.variantOf === parentTerm)));
  const parent = entries.find((e) => !e.variantOf) || entries[0];
  const { basis, ...rest } = parent;
  return { ...plan, applied: removed, suggested: [...plan.suggested, { ...rest, source: rest.source === 'variant' ? 'ai' : rest.source, why: 'You took this out - add it back any time.' }] };
};

// A person adds their own term. It is judged like any other. A contradiction with the campaign's own keywords is refused outright. The
// softer vetoes are shown back and require explicit acknowledgement - a person may know their market better than a lexicon.
const addTerm = ({ plan, term, matchType, positiveKeywords, businessText, campaignText, searchTerms, acknowledgeRisks }) => {
  const evaluated = evaluate({ candidates: [{ term, matchType, intent: 'OTHER', source: 'user', reason: 'Added by you.' }], positiveKeywords, businessText, campaignText, searchTerms });
  const rejected = evaluated.rejected[0];
  const base = rejected || evaluated.suggested[0] || evaluated.applied[0];
  if (!base) throw new AppError('That is not a usable negative keyword.', 400, 'VALIDATION_ERROR');
  if ((plan.applied || []).some((e) => sameTerm(e, base.term))) throw new AppError(`"${base.term}" is already applied.`, 400, 'VALIDATION_ERROR');
  const reasons = rejected?.reasons || [];
  if (reasons.some((r) => r.code === 'BLOCKS_OWN_KEYWORD' || r.code === 'INVALID')) {
    throw new AppError(reasons.filter((r) => r.code === 'BLOCKS_OWN_KEYWORD' || r.code === 'INVALID').map((r) => r.message).join(' '), 400, 'VALIDATION_ERROR');
  }
  if (reasons.length && acknowledgeRisks !== true) {
    const err = new AppError(`Adding "${base.term}" could cost you customers: ${reasons.map((r) => r.message).join(' ')} Confirm you want it anyway.`, 409, 'NEEDS_ACKNOWLEDGEMENT');
    err.risks = reasons;
    throw err;
  }
  const { reasons: _drop, ...rest } = base;
  const entry = { ...rest, source: 'user', basis: 'person', why: reasons.length ? 'Added by you, after being told about the risks above.' : 'Added by you.', acknowledgedRisks: reasons.length ? reasons.map((r) => r.code) : undefined };
  return { ...plan, suggested: (plan.suggested || []).filter((e) => !sameTerm(e, base.term)), applied: [...plan.applied, entry] };
};

const BASELINE_NEGATIVE_ENGINE = {
  INTENTS,
  THRESHOLDS,
  buildPlan,
  evaluate,
  fetchSearchTerms,
  discoverWasteCandidates,
  applySuggested,
  unapplyTerm,
  addTerm,
  appliedTerms,
};

module.exports = {
  BASELINE_NEGATIVE_ENGINE,
  INTENTS,
  INTENT_KEYS,
  THRESHOLDS,
  BUYING_WORDS,
  singular,
  tokens,
  STOPWORDS,
  buildCorpus,
  hasPhrase,
  matchedSignal,
  wouldBlock,
  classify,
  businessSelfText,
  urlText,
  fetchSearchTerms,
  evidenceFor,
  discoverWasteCandidates,
  evaluate,
  buildPlan,
  appliedTerms,
  applySuggested,
  unapplyTerm,
  addTerm,
};
