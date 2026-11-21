// Search-intent architecture.
//
// Before this, a keyword list was "Ad Group 1: keywords...", grouped by whatever theme the AI chose, and every ad group in the campaign shared ONE
// landing page and one style of ad. So "buy leather backpack" (someone ready to pay) could sit in the same ad group as "how to choose a backpack"
// (someone who is learning), with the same ad and the same page - the ad can't speak to both, and Smart Bidding learns from a mixed bag.
//
// The architecture now is a chain, each link decided on purpose:
//
//     Ad group  ->  ONE intent  ->  its keywords  ->  its landing page  ->  its ad message
//
// The AI PROPOSES an intent for each group. Deterministic code CLASSIFIES every keyword on its own words (so a mislabel can't smuggle a "how to"
// into a "ready to buy" group), SPLITS any group that mixes intents, applies a policy for the intents that don't belong in a conversion campaign,
// and picks each group's landing page ONLY from pages that really exist on the business's site - the AI never writes a URL.

const { tokens, STOPWORDS } = require('./googleNegativeKeywords.service');

const INTENTS = {
  TRANSACTIONAL: {
    label: 'Ready to buy',
    messaging: 'The searcher is ready to act. Lead with the concrete offer that is real in the business context (price, delivery, guarantee, availability) and a direct call to action such as Shop, Order or Get a quote.',
  },
  HIGH_INTENT: {
    label: 'Urgent or specific need',
    messaging: 'The searcher has an urgent or very specific need. Lead with speed, availability, location and proof, and a call to action such as Call now or Book today.',
  },
  COMMERCIAL: {
    label: 'Comparing options to buy',
    messaging: 'The searcher is choosing what to buy. Lead with what makes this business a strong choice - quality, range, proof, reviews - and a call to action such as See the range.',
  },
  COMPARISON: {
    label: 'Comparing alternatives',
    messaging: 'The searcher is weighing alternatives. Lead with real differentiators WITHOUT naming any competitor, and a call to action such as See the difference.',
  },
  PROBLEM_AWARE: {
    label: 'Has a problem to solve',
    messaging: 'The searcher has a problem and may not know the solution yet. Name the problem and the fix - empathy first, solution second - and a call to action such as Get it fixed.',
  },
  BRAND: {
    label: 'Looking for this business',
    messaging: 'The searcher already knows the business. Confirm it is the official site and mention what is currently on offer; keep it short and direct.',
  },
  COMPETITOR: {
    label: 'Looking for a competitor',
    messaging: 'The searcher is looking for someone else. NEVER mention the competitor. Give one clear, honest reason to consider this business instead.',
  },
  INFORMATIONAL: {
    label: 'Learning, not buying yet',
    messaging: 'The searcher is learning. Be genuinely helpful rather than salesy, and use a soft call to action such as Learn more.',
  },
};
const INTENT_KEYS = Object.keys(INTENTS);

// Words and phrases that SIGNAL an intent. Matched on whole words (plural-insensitive), contiguous and in order, so "price" is not found inside
// "priceless". Deliberately limited to strong signals: a keyword with none is "unmarked", handled below.
const SIGNALS = {
  COMPARISON: ['vs', 'versus', 'compare', 'comparison', 'alternative', 'alternatives', 'better than', 'difference between'],
  PROBLEM_AWARE: ['problem', 'issue', 'fix', 'broken', 'leaking', 'leak', 'not working', 'stuck', 'cracked', 'damaged', 'stain', 'smell', 'pain', 'noisy', "won't", 'wont', 'keeps', 'error', 'failed', 'blocked', 'clogged', 'burst', 'overheating'],
  INFORMATIONAL: ['how to', 'what is', 'what are', 'why', 'guide', 'tutorial', 'tips', 'ideas', 'meaning', 'definition', 'how do', 'how does', 'learn', 'examples', 'wikipedia', 'explained', 'checklist', 'history of'],
  TRANSACTIONAL: ['buy', 'purchase', 'order', 'shop', 'for sale', 'price', 'pricing', 'cost', 'quote', 'discount', 'deal', 'coupon', 'promo', 'book', 'booking', 'hire', 'rent', 'subscribe', 'sign up', 'free shipping', 'where to buy', 'add to cart', 'on sale', 'cheap', 'cheapest'],
  HIGH_INTENT: ['near me', 'nearby', 'open now', 'emergency', 'urgent', 'same day', 'next day', 'asap', 'open late', 'today', 'tonight', 'now'],
  COMMERCIAL: ['best', 'top', 'review', 'reviews', 'rated', 'recommended', 'recommendation', 'worth it', 'ranking', 'which', 'good', 'affordable', 'premium', 'luxury', 'quality'],
};
// A numeric spec ("20l", "15 inch", "500gb") or round-the-clock availability marks a specific, bottom-of-the-funnel need.
const SPEC_PATTERN = /\b\d+(?:\.\d+)?\s?(?:l|litre|liter|inch|in|cm|mm|kg|gb|tb|hp|w|v|ml|oz|lb|ft)\b|\b24\s?\/\s?7\b|\b24\s?(?:hour|hr)s?\b/i;

// The order is the precedence: the first intent whose signal is present wins.
const PRECEDENCE = ['BRAND', 'COMPETITOR', 'COMPARISON', 'PROBLEM_AWARE', 'INFORMATIONAL', 'TRANSACTIONAL', 'HIGH_INTENT', 'COMMERCIAL'];

const LEGAL_SUFFIXES = new Set(['co', 'inc', 'ltd', 'llc', 'corp', 'company', 'limited', 'pvt', 'plc', 'gmbh', 'the']);

const containsPhrase = (termTokens, phraseTokens) => {
  if (!phraseTokens.length) return false;
  for (let i = 0; i + phraseTokens.length <= termTokens.length; i++) if (phraseTokens.every((t, j) => termTokens[i + j] === t)) return true;
  return false;
};
const hasSignal = (termTokens, phrases) => phrases.find((p) => containsPhrase(termTokens, tokens(p))) || null;

const brandTokens = (name) => tokens(name).filter((t) => !LEGAL_SUFFIXES.has(t) && !STOPWORDS.has(t));

// The names this business is known by, and the competitors it knows about - from the business context, never invented.
const buildIntentContext = (context) => {
  const brandNames = new Set();
  const competitorNames = new Set();
  const add = (set, v) => { const s = String(v ?? '').trim(); if (s.length >= 2) set.add(s); };
  add(brandNames, context?.organization?.name);
  add(brandNames, context?.brandProfile?.name);
  for (const c of context?.competitors || []) add(competitorNames, c?.name);
  String(context?.brandProfile?.competitors || '').split(/[,;\n]/).forEach((n) => add(competitorNames, n));
  // The words this business SELLS - product names and categories, its industry - so a brand that is really just one of those words ("The Bag Co"
  // for a bag shop) is recognized as ambiguous. Built from what it sells, NOT from descriptions that repeat its own name (which would hide a real brand).
  const vocabulary = new Set();
  const sells = [context?.organization?.industry, context?.brandProfile?.products, ...(context?.products || []).flatMap((p) => [p?.name, p?.category])];
  for (const text of sells) for (const t of tokens(text || '')) if (!STOPWORDS.has(t) && t.length >= 3) vocabulary.add(t);
  const brandKeys = new Set([...brandNames].map((n) => brandTokens(n).join(' ')).filter(Boolean));
  // a competitor that is really this business, or empty after cleaning, is not a competitor
  const competitors = [...competitorNames].filter((n) => !brandKeys.has(brandTokens(n).join(' ')) && brandTokens(n).length > 0);
  return { brandNames: [...brandNames], competitorNames: competitors, vocabulary };
};

// ONE keyword's intent, decided on its own words. `basis` says how: 'brand' / 'competitor' / 'signal' (a real word in it), or 'default' for a
// keyword with no signal at all (a bare product term like "leather backpack") - which is unmarked, not secretly something else.
const classifyIntent = (text, ctx = {}) => {
  const raw = String(text ?? '').toLowerCase();
  const tk = tokens(raw);
  // Names are compared without filler words on BOTH sides, so "Briggs & Riley" is found in "briggs and riley luggage". A name that is a SINGLE word which
  // is also something this business sells ("Bag" for a bag shop) is ambiguous and is never matched on that word alone.
  const kc = tk.filter((t) => !STOPWORDS.has(t));
  const nameMatches = (name) => {
    const nt = brandTokens(name);
    if (!nt.length) return false;
    if (nt.length === 1 && ctx.vocabulary?.has(nt[0])) return false;
    return containsPhrase(kc, nt);
  };
  for (const name of ctx.brandNames || []) if (nameMatches(name)) return { intent: 'BRAND', basis: 'brand', matched: name };
  for (const name of ctx.competitorNames || []) if (nameMatches(name)) return { intent: 'COMPETITOR', basis: 'competitor', matched: name };
  for (const intent of PRECEDENCE.slice(2)) {
    const matched = hasSignal(tk, SIGNALS[intent]);
    if (matched) return { intent, basis: 'signal', matched };
    if (intent === 'HIGH_INTENT' && SPEC_PATTERN.test(raw)) return { intent, basis: 'signal', matched: raw.match(SPEC_PATTERN)[0] };
  }
  return { intent: 'COMMERCIAL', basis: 'default', matched: null };
};

// ------------------------------------------------------------- the structure

const uniqueName = (name, taken) => {
  if (!taken.has(name.toLowerCase())) return name;
  for (let i = 2; ; i++) if (!taken.has(`${name} ${i}`.toLowerCase())) return `${name} ${i}`;
};

// Every ad group gets exactly ONE intent. A group that mixes intents is split into one group per intent - whatever the AI grouped together. A keyword
// with no signal takes the intent the AI gave its group (when that is a real intent); otherwise it is the unmarked default (COMMERCIAL).
// groups: [{ adGroupName, keywords:[{text, matchType, source, ...}], source, intent? }]
const splitByIntent = ({ groups, ctx = {} }) => {
  const out = [];
  const split = [];
  const taken = new Set();
  for (const g of groups) {
    const buckets = new Map();
    for (const k of g.keywords) {
      const c = classifyIntent(k.text, ctx);
      const aiHint = INTENTS[g.intent] ? g.intent : null;
      const intent = c.basis === 'default' && aiHint ? aiHint : c.intent;
      const basis = c.basis === 'default' && aiHint ? 'ai' : c.basis;
      if (!buckets.has(intent)) buckets.set(intent, []);
      buckets.get(intent).push({ ...k, intent, intentBasis: basis });
    }
    const intents = [...buckets.keys()];
    for (const intent of intents) {
      const name = intents.length === 1 ? g.adGroupName : `${g.adGroupName} - ${INTENTS[intent].label}`;
      const finalName = uniqueName(name, taken);
      taken.add(finalName.toLowerCase());
      out.push({ adGroupName: finalName, intent, keywords: buckets.get(intent), source: g.source });
    }
    if (intents.length > 1) split.push({ from: g.adGroupName, into: intents.map((i) => ({ intent: i, label: INTENTS[i].label, keywords: buckets.get(i).length })) });
  }
  return { groups: out, split };
};

// Which intents do not belong in a campaign unless a person asked for them:
//   INFORMATIONAL - people who are learning rarely convert, and they dilute conversion-based bidding. Kept for a Traffic goal (where clicks are
//                   the point) and whenever the person typed the keyword themselves.
//   COMPETITOR    - bidding on a competitor's name is a deliberate strategy with its own risks. Only ever kept when the person typed it.
const applyIntentPolicy = ({ groups, goal }) => {
  const dropped = [];
  const kept = [];
  for (const g of groups) {
    const keywords = g.keywords.filter((k) => {
      if (k.source === 'user') return true;
      if (g.intent === 'INFORMATIONAL' && goal !== 'TRAFFIC') {
        dropped.push({ text: k.text, group: g.adGroupName, reasons: ['Someone searching this is learning, not buying - these searches rarely convert and would dilute your conversion-based bidding. They suit content or a Traffic campaign better. Type it yourself if you want it anyway.'] });
        return false;
      }
      if (g.intent === 'COMPETITOR') {
        dropped.push({ text: k.text, group: g.adGroupName, reasons: ["This is a search for a competitor by name. Bidding on a competitor's name is a deliberate strategy, so it is only added when you type it yourself."] });
        return false;
      }
      return true;
    });
    if (keywords.length) kept.push({ ...g, keywords });
  }
  return { groups: kept, dropped };
};

const summarizeIntents = (groups) => {
  const byIntent = {};
  for (const g of groups) byIntent[g.intent] = (byIntent[g.intent] || 0) + g.keywords.length;
  return byIntent;
};

// ------------------------------------------------------------ landing pages

const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, '').toLowerCase(); } catch (e) { return null; } };
const cleanUrl = (url) => { try { const u = new URL(url); u.hash = ''; return u.toString(); } catch (e) { return null; } };
const pathWords = (url) => { try { return tokens(new URL(url).pathname.replace(/[-_/.]+/g, ' ')); } catch (e) { return []; } };

// The pages that REALLY exist on this business's site, from data the platform already holds: product pages, the pages its website import actually
// scraped, and the main page. Never a URL the AI wrote. Pages on any other domain are excluded - traffic stays on the business's own site.
const buildLandingPageCandidates = ({ context, defaultUrl }) => {
  const host = hostOf(defaultUrl);
  if (!host) return [];
  const seen = new Set();
  const out = [];
  const pageKey = (u) => { const x = new URL(u); return `${x.hostname.replace(/^www\./, '').toLowerCase()}${x.pathname.replace(/\/+$/, '')}${x.search}`; };
  const add = (url, kind, title) => {
    const u = cleanUrl(url);
    if (!u || u.length > 2048 || !/^https:/.test(u) || hostOf(u) !== host || seen.has(pageKey(u))) return;
    seen.add(pageKey(u));
    out.push({ url: u, kind, words: new Set([...tokens(title || ''), ...pathWords(u)]), path: new URL(u).pathname.toLowerCase(), title: title || null });
  };
  add(defaultUrl, 'home', null);
  for (const p of context?.products || []) if (p?.url) add(p.url, 'product', [p.name, p.category].filter(Boolean).join(' '));
  // Pages from the saved website import are unverified: they are only candidates, and `add` keeps just https pages on the business's own host.
  for (const url of context?.latestImport?.pagesScraped || []) if (typeof url === 'string') add(url, 'page', null);
  return out;
};

const PATH_HINTS = {
  guide: /\b(blog|guide|guides|learn|how-?to|help|faq|faqs|resources?|advice|tips|articles?|journal|stories|support)\b/,
  collection: /\b(collections?|categor(?:y|ies)|shop|store|range|catalog(?:ue)?)\b/,
  compare: /\b(compare|comparison|alternatives?|vs|versus|why-us|why-choose)\b/,
  service: /\b(services?|solutions?|book|booking|contact|quote|pricing)\b/,
};

// A category page lists several options ("/collections/backpacks", or the "/products" listing); a product page is ONE item ("/products/leather-backpack").
// They serve different searchers, so they are told apart - "products" in a path must not make a single product look like a category.
const isCategory = (c) => PATH_HINTS.collection.test(c.path) || /^\/products\/?$/.test(c.path);
const isProduct = (c) => c.kind === 'product' || /^\/products?\/[^/]+\/?$/.test(c.path);

const MIN_OVERLAP = { TRANSACTIONAL: 0.34, HIGH_INTENT: 0.34, COMMERCIAL: 0.34, COMPARISON: 0.2, PROBLEM_AWARE: 0.2, INFORMATIONAL: 0.2 };

// The landing page for ONE ad group: the real page whose words overlap the group's keywords the most, steered by what the intent needs (a buyer wants
// a product or category page; a learner wants a guide; someone looking for the brand wants the home page). A page that doesn't clear a minimum overlap
// is not chosen: the main landing page is used instead, and the reason says so. No network call is made - this is a choice among known pages.
const chooseLandingPage = ({ group, candidates, defaultUrl }) => {
  const fallback = (why) => ({ url: defaultUrl, reason: why, matched: false });
  if (!candidates.length) return fallback('No other page on your site is known, so your main landing page is used.');
  if (group.intent === 'BRAND') {
    const home = candidates.find((c) => c.kind === 'home');
    return home ? { url: home.url, reason: 'People searching for your name belong on your home page.', matched: true } : fallback('Your main landing page is used.');
  }
  const kw = new Set(group.keywords.flatMap((k) => tokens(k.text).filter((t) => !STOPWORDS.has(t) && t.length >= 3)));
  if (kw.size === 0) return fallback('Your main landing page is used.');
  let best = null;
  for (const c of candidates) {
    const overlap = [...kw].filter((w) => c.words.has(w)).length / kw.size;
    let score = overlap;
    const i = group.intent;
    if (['INFORMATIONAL', 'PROBLEM_AWARE'].includes(i) && PATH_HINTS.guide.test(c.path)) score += 0.4;
    if (['TRANSACTIONAL', 'HIGH_INTENT'].includes(i) && isProduct(c)) score += 0.2; // a buyer wants the item itself
    if (['TRANSACTIONAL', 'HIGH_INTENT'].includes(i) && isCategory(c)) score += 0.1;
    if (i === 'COMMERCIAL' && isCategory(c)) score += 0.4; // someone choosing wants to SEE the options
    if (i === 'COMPARISON' && isCategory(c)) score += 0.15;
    if (i === 'HIGH_INTENT' && PATH_HINTS.service.test(c.path)) score += 0.1;
    if (['COMPARISON', 'COMPETITOR'].includes(i) && PATH_HINTS.compare.test(c.path)) score += 0.4;
    if (c.kind === 'home') score -= 0.15; // the home page only wins if nothing is more specific
    if (!best || score > best.score) best = { c, overlap, score };
  }
  // A category page that is clearly about the same thing qualifies on less overlap: it is the right KIND of page for someone choosing among options.
  const need = isCategory(best.c) && ['TRANSACTIONAL', 'HIGH_INTENT', 'COMMERCIAL', 'COMPARISON'].includes(group.intent) ? Math.min(0.25, MIN_OVERLAP[group.intent] ?? 0.25) : MIN_OVERLAP[group.intent] ?? 0.34;
  const guideLike = ['INFORMATIONAL', 'PROBLEM_AWARE'].includes(group.intent) && PATH_HINTS.guide.test(best.c.path);
  const compareLike = ['COMPARISON', 'COMPETITOR'].includes(group.intent) && PATH_HINTS.compare.test(best.c.path);
  if (best.c.kind === 'home') return fallback('No page on your site matched these keywords better than your main landing page.');
  if (best.overlap >= need || guideLike || compareLike) {
    const what = best.c.kind === 'product' ? `your "${best.c.title}" product page` : `${best.c.path === '/' ? 'a page' : best.c.path}`;
    return { url: best.c.url, reason: `Matched to ${what} - ${guideLike ? 'a guide for people who are learning' : compareLike ? 'a comparison page' : `${Math.round(best.overlap * 100)}% of the keywords' words appear in it`}.`, matched: true };
  }
  return fallback('No page on your site matched these keywords better than your main landing page.');
};

// ---------------------------------------------------------------- ad message

const intentGuidance = (group) => `Searchers in "${group.adGroupName}" are: ${INTENTS[group.intent].label}. ${INTENTS[group.intent].messaging}`;

const mentionsAny = (text, names) => {
  const t = tokens(text).filter((w) => !STOPWORDS.has(w));
  return names.find((n) => { const nt = brandTokens(n); return nt.length > 0 && containsPhrase(t, nt); }) || null;
};

// Ads must never name a competitor (Google restricts using another brand's name in ad text, and it is poor practice anyway). Drops any headline or
// description that does. `names` are the competitors from the business context.
const stripCompetitorMentions = ({ headlines, descriptions, competitorNames }) => {
  const clean = (list) => list.filter((t) => !mentionsAny(t, competitorNames));
  const h = clean(headlines);
  const d = clean(descriptions);
  return { headlines: h, descriptions: d, removed: headlines.length - h.length + (descriptions.length - d.length) };
};

module.exports = {
  INTENTS,
  INTENT_KEYS,
  SIGNALS,
  PRECEDENCE,
  buildIntentContext,
  classifyIntent,
  splitByIntent,
  applyIntentPolicy,
  summarizeIntents,
  buildLandingPageCandidates,
  chooseLandingPage,
  intentGuidance,
  stripCompetitorMentions,
  mentionsAny,
};
