// Google Search keyword generation.
//
// The old behaviour: with no campaign plan (the plan is optional, so that is the DEFAULT path for anyone who skips the planner), or a plan that
// came back with no keywords, the keyword list became ONE BROAD-match keyword made of the first three words of the goal sentence. "I want to
// increase online sales of premium leather travel bags" became the keyword "I want to". A campaign built on that would spend real money on
// nothing. Even the planner's own keywords were never checked: only "has text and a valid match type".
//
// Now no keyword reaches a live campaign without surviving deterministic checks, whatever its source (plan, AI, the person, Google's Keyword
// Planner). If nothing valid exists the draft STOPS with a plain explanation of what to do - it never invents a keyword, and the AI's ad copy
// is never even requested.

const AppError = require('../errors/AppError');
const schemas = require('./ai/schemas');
const { parseAiJson } = require('../utils/parseAiJson.util');
const { tokens, STOPWORDS, INTENTS, classify, buildCorpus, matchedSignal, wouldBlock } = require('./googleNegativeKeywords.service');
const intentArch = require('./googleIntent.service');

const LIMITS = {
  // Google's keyword limits: 80 characters, no more than 10 words, only letters, digits and a small set of symbols.
  MAX_CHARS: 80,
  MAX_WORDS: 10,
  MAX_PER_GROUP: 20,
  MAX_GROUPS: 8,
  MAX_TOTAL: 80,
  // A campaign with fewer valid keywords than this still goes ahead (a tiny niche is real) - but is flagged as thin, and Google's
  // Keyword Planner is asked for more real ideas first.
  THIN_BELOW: 3,
  IDEAS_SEEDS: 5, // the ideas API takes a limited number of seed keywords; stay well inside it
  IDEAS_ADDED: 10,
  IDEAS_PAGE: 100,
  METRIC_BATCH: 100,
  MIN_RELIABLE_SAMPLE: 1, // see applyDemand: at least one keyword with volume proves the data is working
};
const ALLOWED_CHARS = /^[\p{L}\p{N} '&+./:_#$-]+$/u;

// Openers that make a phrase a sentence about the advertiser, not something a customer types ("I want to...", "we need...").
const FIRST_PERSON_OPENERS = ['i', 'we', 'my', 'our', 'us', 'want', 'wanna', 'need', 'please', 'would', 'looking', 'trying', 'hoping', 'help', 'let'];
// Words that describe a MARKETING GOAL, not a product. A phrase made only of these, that is not what the business itself talks about, is the goal restated.
const GOAL_FILLER = new Set(['increase', 'grow', 'boost', 'improve', 'get', 'more', 'sales', 'sale', 'online', 'business', 'customers', 'customer', 'leads', 'lead', 'traffic', 'website', 'site', 'revenue', 'marketing', 'ads', 'ad', 'advertising', 'promote', 'new', 'better', 'results', 'growth', 'profit', 'profits', 'orders', 'clicks', 'visitors', 'followers', 'reach', 'brand', 'awareness', 'campaign', 'goal', 'goals']);

const clean = (v) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
// Filler for keyword purposes: the shared stopwords plus auxiliaries and connectors, so "to be" or "and so" is not mistaken for a keyword.
const FILLER = new Set([...STOPWORDS, 'be', 'was', 'were', 'been', 'am', 'has', 'have', 'had', 'will', 'this', 'that', 'these', 'those', 'as', 'if', 'so', 'but', 'not', 'no', 'yes', 'up', 'out', 'about', 'just', 'very', 'also', 'then', 'than', 'there', 'here']);
const contentWords = (t) => t.filter((w) => !FILLER.has(w));

// Conversion-based Smart Bidding strategies. Google: "it's critical to use Smart Bidding with broad match", and the broad match setting is
// only available with conversion-based Smart Bidding. Maximize Clicks is not Smart Bidding.
const SMART_BIDDING_STRATEGIES = ['MAXIMIZE_CONVERSIONS', 'MAXIMIZE_CONVERSION_VALUE'];
const isSmartBidding = (strategy) => SMART_BIDDING_STRATEGIES.includes(strategy);

// ------------------------------------------------------------------ vetting

// Judges ONE keyword. Returns { keep, text, matchType, reasons[] (why dropped), notes[] (why changed), warnings[] }.
//   ctx: { corpus (business + campaign words), goalTokens, smartBidding }
const vetKeyword = ({ text, matchType, source }, ctx) => {
  const t = clean(text);
  const tk = tokens(t);
  const out = { keep: false, text: t, matchType: 'PHRASE', source, reasons: [], notes: [], warnings: [] };
  const drop = (m) => { out.reasons.push(m); return out; };

  if (t.length < 2) return drop('Too short to be a keyword.');
  if (t.length > LIMITS.MAX_CHARS) return drop(`Longer than Google's ${LIMITS.MAX_CHARS}-character limit for a keyword.`);
  if (t.split(' ').length > LIMITS.MAX_WORDS) return drop(`More than Google's ${LIMITS.MAX_WORDS}-word limit for a keyword.`);
  if (!ALLOWED_CHARS.test(t)) return drop('Contains characters Google does not allow in a keyword.');
  const content = contentWords(tk);
  if (content.length === 0 || content.every((w) => /^\d+$/.test(w) || w.length < 2)) return drop('Made only of filler words or numbers - not something anyone searches for.');

  const raw = t.split(' ');
  if (FIRST_PERSON_OPENERS.includes(raw[0])) return drop('Reads like a sentence about your goal ("' + t + '"), not something a customer would type into Google.');

  // The goal restated: only marketing-goal words, and not what this business itself talks about.
  // (exempt when the business itself uses all of those words: "online marketing" is a fine keyword for a marketing agency.)
  if (content.every((w) => GOAL_FILLER.has(w)) && !content.every((w) => ctx.corpus.words.has(w))) {
    return drop('A marketing goal ("' + t + '"), not a search - it names what you want, not what a customer would look for.');
  }

  // Job seekers are the one intent that is safe to judge: unless the business is in employment/education/HR, "x jobs" brings people
  // looking for work. A keyword the PERSON typed is respected (warned about, not dropped).
  const intent = classify(tk, 'OTHER');
  if (intent !== 'OTHER' && intent !== 'COMPETITOR') {
    const yours = matchedSignal(intent, ctx.corpus);
    if (!yours) {
      if (intent === 'JOB_SEEKER' && source !== 'user') return drop(`People who search this are looking for ${INTENTS[intent].label.replace('job seekers', 'jobs')}, which your business does not offer.`);
      out.warnings.push(`Attracts ${INTENTS[intent].label} - fine if that is your market; otherwise consider a tighter keyword.`);
    }
  }

  // Match type. Never trust a bare BROAD: Google says it is critical to use Smart Bidding with broad match, and a single word is the loosest
  // trigger there is.
  let mt = ['BROAD', 'PHRASE', 'EXACT'].includes(matchType) ? matchType : 'PHRASE';
  if (!['BROAD', 'PHRASE', 'EXACT'].includes(matchType)) out.notes.push('No valid match type was given, so phrase match is used.');
  if (mt === 'BROAD' && !ctx.smartBidding) {
    mt = 'PHRASE';
    out.notes.push("Broad match was changed to phrase match: Google says it is critical to use Smart Bidding with broad match, and this campaign isn't using conversion-based Smart Bidding.");
  } else if (mt === 'BROAD' && t.split(' ').length < 2) {
    mt = 'PHRASE';
    out.notes.push('A single word is too loose to match broadly, so phrase match is used.');
  }
  return { ...out, keep: true, matchType: mt };
};

const cleanGroupName = (name, fallback) => String(name ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || fallback;

// Vets whole groups. Cross-group duplicates are dropped (a keyword text+match type exists once), groups left empty disappear, caps apply.
// `userKeywords` become their own group, judged like everything else.
const vetGroups = ({ groups, userKeywords = [], businessText = '', goalDescription = '', smartBidding = false }) => {
  const corpus = buildCorpus(businessText);
  const ctx = { corpus, smartBidding };
  const seen = new Map(); // "text|MT" -> group name
  const kept = [];
  const dropped = [];
  const changed = [];
  const warnings = [];
  let total = 0;
  const all = [...(groups || []).map((g) => ({ ...g, source: g.source || 'plan' }))];
  if (userKeywords.length) all.push({ adGroupName: 'Your keywords', source: 'user', keywords: userKeywords.map((text) => ({ text, matchType: 'PHRASE' })) });

  for (const g of all.slice(0, LIMITS.MAX_GROUPS + (userKeywords.length ? 1 : 0))) {
    const name = cleanGroupName(g.adGroupName, 'Keywords');
    const groupKeywords = [];
    for (const k of Array.isArray(g.keywords) ? g.keywords : []) {
      const verdict = vetKeyword({ text: k?.text, matchType: k?.matchType, source: k?.source || g.source }, ctx);
      if (!verdict.keep) {
        dropped.push({ text: clean(k?.text) || String(k?.text ?? ''), group: name, reasons: verdict.reasons });
        continue;
      }
      const key = `${verdict.text}|${verdict.matchType}`;
      if (seen.has(key)) {
        dropped.push({ text: verdict.text, group: name, reasons: [`Already used in "${seen.get(key)}".`] });
        continue;
      }
      if (groupKeywords.length >= LIMITS.MAX_PER_GROUP || total >= LIMITS.MAX_TOTAL) {
        dropped.push({ text: verdict.text, group: name, reasons: ['Over the limit for this campaign - the first keywords were kept.'] });
        continue;
      }
      seen.set(key, name);
      total += 1;
      groupKeywords.push({ text: verdict.text, matchType: verdict.matchType, source: verdict.source });
      if (verdict.notes.length) changed.push({ text: verdict.text, group: name, notes: verdict.notes });
      if (verdict.warnings.length) warnings.push(...verdict.warnings.map((w) => `"${verdict.text}": ${w}`));
    }
    if (groupKeywords.length > 0) kept.push({ adGroupName: uniqueName(name, kept), keywords: groupKeywords, source: g.source, intent: g.intent });
  }
  return { groups: kept, dropped, changed, warnings };
};

const uniqueName = (name, existing) => {
  const used = new Set(existing.map((g) => g.adGroupName.toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  for (let i = 2; ; i++) if (!used.has(`${name} ${i}`.toLowerCase())) return `${name} ${i}`;
};

const countKeywords = (groups) => groups.reduce((n, g) => n + g.keywords.length, 0);

// ------------------------------------------------------------- real demand

// Google Keyword Planner's numbers for these keywords. `post(body)` POSTs to customers/{id}:generateKeywordHistoricalMetrics and resolves to the
// body. { ok:false } when unreadable. A keyword absent from the response is `null` (unknown); present without a figure is 0.
const fetchKeywordMetrics = async ({ post, keywords, geoTargetConstants }) => {
  const byText = new Map();
  const unique = [...new Set(keywords)];
  try {
    for (let i = 0; i < unique.length; i += LIMITS.METRIC_BATCH) {
      const body = await post({
        keywords: unique.slice(i, i + LIMITS.METRIC_BATCH),
        geoTargetConstants: geoTargetConstants?.length ? geoTargetConstants : undefined,
        keywordPlanNetwork: 'GOOGLE_SEARCH',
      });
      for (const r of body.results || []) {
        const text = clean(r.text);
        if (!text) continue;
        const m = r.keywordMetrics || {};
        byText.set(text, { volume: Number(m.avgMonthlySearches || 0), competition: m.competition || null });
      }
    }
    return { ok: true, byText };
  } catch (err) {
    return { ok: false, byText };
  }
};

// Drops keywords with no measurable demand - but ONLY when this same lookup proves the data works (at least one keyword has volume). If every
// keyword comes back empty, that could be a data limitation of the account or access level, and wiping out a valid campaign over it would be
// worse than keeping keywords that might be quiet: they are kept, and the person is told.
const applyDemand = ({ groups, metrics }) => {
  const dropped = [];
  const warnings = [];
  if (!metrics?.ok) {
    return { groups, dropped, warnings: ['Search volume could not be checked, so no keyword was filtered for demand.'], checked: false };
  }
  const known = groups.flatMap((g) => g.keywords).map((k) => metrics.byText.get(k.text)).filter(Boolean);
  const dataWorks = known.some((m) => m.volume > 0);
  const out = [];
  for (const g of groups) {
    const keywords = [];
    for (const k of g.keywords) {
      const m = metrics.byText.get(k.text);
      const withMetrics = m ? { ...k, volume: m.volume, competition: m.competition } : k;
      if (m && m.volume === 0 && dataWorks) {
        dropped.push({ text: k.text, group: g.adGroupName, reasons: ['Google reports no measurable monthly searches for this - ads on it would almost never show.'] });
        continue;
      }
      keywords.push(withMetrics);
    }
    if (keywords.length) out.push({ ...g, keywords });
  }
  if (!dataWorks && known.length > 0) warnings.push('Google reported no search volume for ANY of these keywords. That may be a limitation of the data available for this account - or genuinely tiny demand - so none were removed for it.');
  return { groups: out, dropped, warnings, checked: true };
};

// ---------------------------------------------------------- real ideas

// Real searches from Google's Keyword Planner, seeded by the landing page and/or keywords. Exactly one seed type is allowed by the API
// (keywords + URL together gives more ideas than the URL alone). `post(body)` POSTs to customers/{id}:generateKeywordIdeas.
const fetchKeywordIdeas = async ({ post, seedKeywords = [], url, geoTargetConstants }) => {
  const seeds = seedKeywords.slice(0, LIMITS.IDEAS_SEEDS);
  const body = {
    keywordPlanNetwork: 'GOOGLE_SEARCH',
    geoTargetConstants: geoTargetConstants?.length ? geoTargetConstants.slice(0, 10) : undefined, // the API takes at most 10
    includeAdultKeywords: false,
    pageSize: LIMITS.IDEAS_PAGE,
  };
  if (seeds.length && url) body.keywordAndUrlSeed = { url, keywords: seeds };
  else if (seeds.length) body.keywordSeed = { keywords: seeds };
  else if (url) body.urlSeed = { url };
  else return [];
  try {
    const res = await post(body);
    return (res.results || [])
      .map((r) => ({ text: clean(r.text), volume: Number(r.keywordIdeaMetrics?.avgMonthlySearches || 0), competition: r.keywordIdeaMetrics?.competition || null }))
      .filter((r) => r.text);
  } catch (err) {
    return [];
  }
};

// Turns raw ideas into vetted additions: relevant to what the business and the valid keywords are about, with real volume, passing every check.
const ideasToGroup = ({ ideas, existing, businessText, goalDescription, smartBidding }) => {
  const corpus = buildCorpus(businessText, ...existing.flatMap((g) => g.keywords.map((k) => k.text)));
  const have = new Set(existing.flatMap((g) => g.keywords.map((k) => k.text)));
  const relevant = ideas
    .filter((i) => i.volume > 0 && !have.has(i.text))
    .filter((i) => contentWords(tokens(i.text)).some((w) => w.length >= 3 && corpus.words.has(w)))
    .sort((a, b) => b.volume - a.volume || a.text.split(' ').length - b.text.split(' ').length);
  const vetted = vetGroups({ groups: [{ adGroupName: 'Related searches', source: 'ideas', keywords: relevant.slice(0, LIMITS.IDEAS_ADDED * 3).map((i) => ({ text: i.text, matchType: 'PHRASE' })) }], businessText, goalDescription, smartBidding });
  const group = vetted.groups[0];
  if (!group) return null;
  const byText = new Map(relevant.map((i) => [i.text, i]));
  group.keywords = group.keywords.slice(0, LIMITS.IDEAS_ADDED).map((k) => ({ ...k, source: 'ideas', volume: byText.get(k.text)?.volume, competition: byText.get(k.text)?.competition }));
  group.adGroupName = 'Related searches';
  return group;
};

// --------------------------------------------------------- AI proposal

const PROPOSE_SYSTEM = `You are building the keyword list for a Google Search Ads campaign. Given a business's real context and a goal, propose ad groups and keywords.

A keyword is what a customer would TYPE into Google when they want what this business sells - usually 2-5 words, specific to a real product or service. It is NEVER a sentence about the advertiser's goal: never "I want to", never "increase online sales", never the goal restated. Ground every keyword in the real products, services and customer language in the context. Do not include a word that attracts a different audience (jobs seekers, learners, free-seekers) unless the business serves them.

Use 2-6 ad groups, each a specific theme, each with 3-10 keywords. For each keyword choose a matchType (BROAD, PHRASE or EXACT); prefer PHRASE and EXACT.

SEARCH INTENT: every ad group must have exactly ONE intent, and all of its keywords must share it. Label each group with "intent" - one of:
- TRANSACTIONAL: ready to buy or act ("buy leather backpack", "leather backpack price", "order ...")
- HIGH_INTENT: urgent or very specific need ("emergency plumber", "... near me", a size or model)
- COMMERCIAL: choosing what to buy ("best leather backpack", "leather backpack reviews", a bare product term)
- COMPARISON: weighing alternatives ("x vs y", "alternatives to ...")
- PROBLEM_AWARE: has a problem and is looking for a fix ("leaking tap", "backpack zipper broke")
- BRAND: searching for this business by name
- COMPETITOR: searching for a competitor by name
- INFORMATIONAL: learning, not buying ("how to choose a backpack", "what is full grain leather")
Never mix intents in one group: "buy leather backpack" and "how to choose a backpack" belong in DIFFERENT ad groups, because they need different ads and different landing pages. Do not propose competitor names unless they appear in the business context.

Respond with ONLY JSON: {"keywordGroups": [{"adGroupName": "string", "intent": "TRANSACTIONAL", "keywords": [{"text": "string", "matchType": "PHRASE"}]}]}`;

// A focused AI call for keywords alone - used when there is no plan (or the plan had none). Returns raw groups; nothing here is trusted until vetted.
const proposeKeywordGroups = async ({ generateText, businessContextText, goalDescription, finalUrl }) => {
  try {
    const raw = await generateText({
      json: true,
      schema: schemas.googleKeywordGroups(),
      system: PROPOSE_SYSTEM,
      prompt: [`Business context:\n${businessContextText}`, `Goal (what the advertiser wants - NOT a keyword): "${goalDescription}"`, `Landing page: ${finalUrl}`].join('\n\n'),
      maxTokens: 1500,
    });
    const parsed = parseAiJson(raw);
    return (Array.isArray(parsed?.keywordGroups) ? parsed.keywordGroups : []).map((g) => ({ ...g, source: 'ai' }));
  } catch (err) {
    console.error('[googleKeywords] keyword proposal failed:', err.message);
    return [];
  }
};

// ------------------------------------------------------------ the pipeline

const summarizeReasons = (dropped) => {
  const counts = {};
  for (const d of dropped) {
    const r = d.reasons[0] || 'Not usable.';
    const bucket = r.startsWith('Reads like') ? 'read like sentences about your goal' : r.startsWith('A marketing goal') ? 'were just your goal restated' : r.startsWith('Made only of filler') ? 'were only filler words' : r.startsWith('People who search') ? 'attract people looking for jobs' : r.startsWith('Google reports no') ? 'have no search volume' : r.startsWith('Contains characters') ? 'used characters Google does not allow' : 'were not usable';
    counts[bucket] = (counts[bucket] || 0) + 1;
  }
  return Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(', ');
};

// Finds a valid keyword list or STOPS. Order of attempts, each vetted identically:
//   1. the plan's keywords (if any) and anything the person typed
//   2. if none are valid: the AI proposes keywords properly
//   3. real demand check (Keyword Planner), when reachable
//   4. if still thinner than THIN_BELOW: real ideas from Keyword Planner seeded by the landing page and the valid keywords
// With nothing valid at the end it throws NO_VALID_KEYWORDS - the caller must not invent anything.
//   io: { generateText, metricsPost, ideasPost } - each optional; missing/unreachable simply means that step is skipped.
const resolveKeywordGroups = async ({ plan, userKeywords = [], goalDescription, businessText, businessContextText, finalUrl, geoTargetConstants, smartBidding, intentCtx = {}, goal, io = {} }) => {
  const report = { steps: [], dropped: [], changed: [], warnings: [], addedFromIdeas: 0, demandChecked: false, thin: false, intents: { split: [], droppedByPolicy: 0, counts: {} } };
  const vet = (groups, users = []) => vetGroups({ groups, userKeywords: users, businessText, goalDescription, smartBidding });
  const absorb = (v) => { report.dropped.push(...v.dropped); report.changed.push(...v.changed); report.warnings.push(...v.warnings); };

  // Search intent: after vetting, every group is split so it has exactly ONE intent, and the intents that don't belong in a conversion campaign are
  // dropped (see googleIntent.service). Done at each stage so the counts below - and the decision to ask the AI for more - reflect what will really run.
  const shape = (groups) => {
    const s = intentArch.splitByIntent({ groups, ctx: intentCtx });
    const p = intentArch.applyIntentPolicy({ groups: s.groups, goal });
    report.intents.split.push(...s.split);
    report.intents.droppedByPolicy += p.dropped.length;
    report.dropped.push(...p.dropped);
    return p.groups;
  };

  let planGroups = Array.isArray(plan?.keywordRecommendations) ? plan.keywordRecommendations.map((g) => ({ ...g, source: 'plan' })) : [];
  let vetted = vet(planGroups, userKeywords);
  absorb(vetted);
  let shaped = shape(vetted.groups);
  report.steps.push(planGroups.length ? 'checked the plan\'s keywords' : 'no plan keywords');

  // Keywords the person typed don't count as "the plan had keywords": with none from the plan, the AI still proposes a proper list around them.
  if (countKeywords(shaped.filter((g) => g.source !== 'user')) === 0 && io.generateText) {
    const proposed = await proposeKeywordGroups({ generateText: io.generateText, businessContextText, goalDescription, finalUrl });
    report.steps.push('asked the AI to propose keywords');
    vetted = vet(proposed, userKeywords);
    absorb(vetted);
    report.intents.split = [];
    shaped = shape(vetted.groups);
  }

  let groups = shaped;
  if (groups.length > 0 && io.metricsPost) {
    const metrics = await fetchKeywordMetrics({ post: io.metricsPost, keywords: groups.flatMap((g) => g.keywords.map((k) => k.text)), geoTargetConstants });
    const demand = applyDemand({ groups, metrics });
    groups = demand.groups;
    report.dropped.push(...demand.dropped);
    report.warnings.push(...demand.warnings);
    report.demandChecked = demand.checked;
    report.steps.push(demand.checked ? 'checked real search volume' : 'search volume unavailable');
  }

  if (countKeywords(groups) < LIMITS.THIN_BELOW && io.ideasPost) {
    const seeds = groups.flatMap((g) => g.keywords.map((k) => k.text)).slice(0, LIMITS.IDEAS_SEEDS);
    const ideas = await fetchKeywordIdeas({ post: io.ideasPost, seedKeywords: seeds, url: finalUrl, geoTargetConstants });
    report.steps.push(`asked Google Keyword Planner for ideas (${ideas.length} returned)`);
    const added = ideasToGroup({ ideas, existing: groups, businessText, goalDescription, smartBidding });
    if (added) {
      // real ideas are judged by intent too ("how to..." ideas are plentiful): split, policy, and unique names against what is already there
      for (const g of shape([added])) {
        groups = [...groups, { ...g, adGroupName: uniqueName(g.adGroupName, groups) }];
        report.addedFromIdeas += g.keywords.length;
      }
    }
  }

  const total = countKeywords(groups);
  if (total === 0) {
    const why = summarizeReasons(report.dropped);
    throw new AppError(
      `We couldn't build a valid keyword list for this campaign, so nothing was created${why ? ` (${why})` : ''}. ` +
        `To fix it: add more detail about what you sell to your business profile or to the goal, pick a campaign plan that has keywords, or type the exact keywords you want to target.`,
      422,
      'NO_VALID_KEYWORDS'
    );
  }
  if (total < LIMITS.THIN_BELOW) {
    report.thin = true;
    report.warnings.push(`Only ${total} valid keyword${total === 1 ? '' : 's'} could be found - this campaign will reach a narrow set of searches.`);
  }
  report.intents.counts = intentArch.summarizeIntents(groups);
  return { groups, report: { ...report, kept: total } };
};

// A person's edits to a SAVED draft's keywords. An added keyword goes through the very same vetting as one the AI proposed (a keyword the person
// types is respected on intent - kept with a warning - but never on text limits, goal-style phrases, duplicates, or the match-type rule), and it can't
// contradict the rest of the draft: it may not be one that an applied negative keyword would block (the mirror of the check that stops a negative
// from blocking a keyword). Removing the last keyword of an ad group removes that ad group; removing every keyword is refused - a campaign must keep
// at least one. Pure: nothing is saved here. `groups`: [{ id, name, keywords:[{text, matchType}] }]; `appliedNegatives`: [{ term, matchType }].
const applyKeywordEdits = ({ groups, remove = [], add = [], businessText = '', smartBidding = false, appliedNegatives = [], intentCtx = {} }) => {
  const work = groups.map((g) => ({ ...g, keywords: (g.keywords || []).map((k) => ({ ...k })) }));
  const find = (id) => work.find((g) => String(g.id) === String(id));
  const fail = (m) => { throw new AppError(m, 400, 'VALIDATION_ERROR'); };
  const removed = [];
  const added = [];
  const notes = [];
  const warnings = [];

  for (const r of remove) {
    const g = find(r.adGroupId) || fail('That ad group was not found on this draft.');
    const idx = g.keywords.findIndex((k) => clean(k.text) === clean(r.text) && (!r.matchType || k.matchType === r.matchType));
    if (idx < 0) fail(`"${clean(r.text)}" isn't a keyword in "${g.name}".`);
    removed.push({ text: g.keywords[idx].text, matchType: g.keywords[idx].matchType, group: g.name });
    g.keywords.splice(idx, 1);
  }

  const ctx = { corpus: buildCorpus(businessText), smartBidding };
  const existing = new Set(work.flatMap((g) => g.keywords.map((k) => `${clean(k.text)}|${k.matchType}`)));
  let total = work.reduce((n, g) => n + g.keywords.length, 0);
  for (const a of add) {
    const g = find(a.adGroupId) || fail('That ad group was not found on this draft.');
    const v = vetKeyword({ text: a.text, matchType: a.matchType, source: 'user' }, ctx);
    if (!v.keep) fail(`"${clean(a.text)}" can't be added: ${v.reasons.join(' ')}`);
    // One ad group, one intent: a keyword can only join an ad group whose searchers are in the same frame of mind. (A keyword with no signal of its own
    // - a bare product term - simply takes its ad group's intent, exactly as at generation.)
    if (g.intent) {
      const c = intentArch.classifyIntent(v.text, intentCtx);
      if (c.basis !== 'default' && c.intent !== g.intent) {
        const homes = work.filter((x) => x.intent === c.intent).map((x) => `"${x.name}"`);
        fail(`"${v.text}" is a "${intentArch.INTENTS[c.intent].label}" search, but "${g.name}" is for people who are "${intentArch.INTENTS[g.intent].label}". Mixing them would give two kinds of searcher the same ad and the same page. ${homes.length ? `Add it to ${homes.join(' or ')} instead.` : 'This campaign has no ad group for that kind of search yet - type it before generating, or regenerate.'}`);
      }
    }
    if (existing.has(`${v.text}|${v.matchType}`)) fail(`"${v.text}" (${v.matchType.toLowerCase()} match) is already a keyword in this campaign.`);
    if (g.keywords.length >= LIMITS.MAX_PER_GROUP) fail(`"${g.name}" already has the maximum of ${LIMITS.MAX_PER_GROUP} keywords.`);
    if (total >= LIMITS.MAX_TOTAL) fail(`This campaign already has the maximum of ${LIMITS.MAX_TOTAL} keywords.`);
    const blocker = appliedNegatives.find((n) => wouldBlock({ tokens: tokens(n.term), matchType: n.matchType === 'EXACT' ? 'EXACT' : 'PHRASE' }, tokens(v.text)));
    if (blocker) fail(`"${v.text}" would be blocked by your negative keyword "${blocker.term}", so it could never show. Take that negative keyword out first, or choose a different keyword.`);
    const ci = g.intent ? intentArch.classifyIntent(v.text, intentCtx) : null;
    g.keywords.push({ text: v.text, matchType: v.matchType, source: 'user', ...(ci ? { intent: ci.basis === 'default' ? g.intent : ci.intent, intentBasis: ci.basis === 'default' ? 'group' : ci.basis } : {}) });
    existing.add(`${v.text}|${v.matchType}`);
    total += 1;
    added.push({ text: v.text, matchType: v.matchType, group: g.name });
    notes.push(...v.notes.map((n) => `"${v.text}": ${n}`));
    warnings.push(...v.warnings.map((w) => `"${v.text}": ${w}`));
  }

  const remaining = work.filter((g) => g.keywords.length > 0);
  if (remaining.length === 0) fail('A campaign needs at least one keyword. Add another keyword before removing the last one.');
  return { groups: remaining, removedGroups: work.filter((g) => g.keywords.length === 0).map((g) => ({ id: g.id, name: g.name })), removed, added, notes, warnings };
};

// The no-network subset, for the planner: the same hygiene and junk checks, so junk is never stored on a plan.
const vetPlanKeywords = ({ keywordGroups, businessText, goalDescription }) => vetGroups({ groups: keywordGroups, businessText, goalDescription, smartBidding: true });

module.exports = {
  LIMITS,
  FIRST_PERSON_OPENERS,
  GOAL_FILLER,
  SMART_BIDDING_STRATEGIES,
  isSmartBidding,
  vetKeyword,
  vetGroups,
  vetPlanKeywords,
  applyKeywordEdits,
  fetchKeywordMetrics,
  applyDemand,
  fetchKeywordIdeas,
  ideasToGroup,
  proposeKeywordGroups,
  resolveKeywordGroups,
  summarizeReasons,
};
