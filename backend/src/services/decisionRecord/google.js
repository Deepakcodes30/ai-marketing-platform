const shared = require('./shared');

const REASONING_KEYS = ['creativeWhy'];
const CHANNEL_LABELS = { SEARCH: 'Search', PERFORMANCE_MAX: 'Performance Max' };
const MODE_LABELS = { WORLDWIDE: 'Worldwide', COUNTRIES: 'Countries', STATES: 'States / regions', CITIES: 'Cities & postal areas', RADIUS: 'Radius around a place' };
const money = (n, currency) => `${Number(n).toFixed(2)} ${currency}`;
const asText = (item) => (typeof item === 'string' ? item : item?.message || item?.text || item?.title || null);
const textList = (list) => (Array.isArray(list) ? list.map(asText).filter(Boolean) : []);

const describeLocation = (loc) => {
  if (!loc) return [];
  const facts = [`Where it runs: ${MODE_LABELS[loc.mode] || loc.mode}`];
  const names = (loc.targets || []).map((t) => t.canonicalName || t.name).filter(Boolean);
  if (names.length) facts.push(`Places: ${names.join('; ')}`);
  (loc.proximities || []).forEach((p) => p?.label && facts.push(`Radius: ${p.label}`));
  const out = (loc.exclusions || []).map((t) => t.canonicalName || t.name).filter(Boolean);
  if (out.length) facts.push(`Excluded: ${out.join('; ')}`);
  return facts;
};

// Bidding, location and keywords on Google are decided by the platform's own rules (the AI only writes the ad copy), so the reasons for those sections are the real
// rules that fired, marked source "platform". Only the creative reason is the AI's own.
const buildGoogleDecisionRecord = (input) => {
  const { data, currency, channelType, bidding, location, keywordGroups, keywordReport, negativeKeywords, creative, reasoning, inputs, learning, plan, conversionBased } = input;
  const biddingRationale = textList(bidding?.rationale);
  const conversions30 = bidding?.signals?.conversionsLast30Days;

  const factors = [
    shared.brainDepthFactor(inputs.brain.characters),
    shared.dnaFactor(inputs.dna, 'Ad DNA report'),
    shared.learningFactor(learning.selections),
    channelType === 'SEARCH'
      ? { key: 'keyword_evidence', label: 'Keyword evidence', points: keywordReport?.demandChecked ? 1 : 0, max: 1, note: keywordReport?.demandChecked ? 'Keywords were checked against Google\'s real search demand.' : 'Search demand could not be checked, so keywords rest on the business description.' }
      : { key: 'keyword_evidence', label: 'Keyword evidence', applicable: false, points: 0, max: 1, note: '' },
    { key: 'conversion_data', label: 'Conversion history', applicable: Boolean(conversionBased), points: conversions30 >= 30 ? 2 : conversions30 > 0 ? 1 : 0, max: 2, note: conversions30 > 0 ? `${conversions30} conversions in the last 30 days to learn from.` : 'No recent conversions for Google\'s bidding to learn from.' },
    shared.explainedFactor(reasoning, REASONING_KEYS),
  ];

  const dataUsed = [
    shared.brainEntry(inputs.brain),
    shared.dnaEntry(inputs.dna, 'Ad DNA'),
    shared.strategyEntry(inputs.strategy),
    shared.learningEntry(learning.selections),
    channelType === 'SEARCH' && keywordReport?.demandChecked ? shared.dataEntry('keyword_demand', 'Keyword data from Google', 'real search volume checked for the keywords') : null,
    keywordReport?.addedFromIdeas ? shared.dataEntry('keyword_ideas', `${keywordReport.addedFromIdeas} keyword ideas from Google Keyword Planner`, null) : null,
    bidding?.signals ? shared.dataEntry('account_history', 'Campaign data from this Google Ads account', conversions30 != null ? `${conversions30} conversions in the last 30 days` : 'account conversion signals') : null,
    plan ? shared.dataEntry('campaign_plan', `Campaign plan #${plan.id}`, 'recommended channel, ad groups and keywords') : null,
    shared.dataEntry('person_inputs', 'Your own inputs', `goal, daily budget of ${money(data.budgetAmount, currency)}${data.endDate ? `, ends ${data.endDate}` : ''}`),
  ].filter(Boolean);

  const risks = [];
  const add = (text) => risks.push({ source: 'platform', text });
  textList(bidding?.warnings).forEach(add);
  textList(keywordReport?.warnings).forEach(add);
  if (keywordReport?.thin) add('Very few keywords survived the checks, so reach will be limited.');
  if (!inputs.dna) add('There is no proven ad-copy pattern yet, so the copy is untested for this business.');
  if (conversionBased && !(conversions30 > 0)) add('Conversion-based bidding has no recent conversions to learn from, so results will be unpredictable at first.');
  if (location?.mode === 'WORLDWIDE') add('The campaign targets worldwide, so spend can go to countries you do not serve.');
  if (inputs.brain.characters < 500) add('The Business Brain holds very little about this business, so the copy rests on limited knowledge.');
  reasoning.risks.forEach((text) => risks.push({ source: 'ai', text }));

  const isSearch = channelType === 'SEARCH';
  return {
    confidence: shared.scoreConfidence(factors),
    record: {
      schemaVersion: 1,
      platform: 'google',
      about: 'Facts were recorded by the platform when the campaign was generated. Reasons marked "platform" come from the rules that actually decided bidding, location and keywords; the creative reason is the AI\'s own. Confidence is computed from evidence.',
      goal: { text: data.goalDescription, businessGoal: data.businessGoal },
      objective: {
        value: bidding?.strategy || null,
        label: `${CHANNEL_LABELS[channelType]} campaign${bidding?.strategy ? `, ${String(bidding.strategy).toLowerCase().replace(/_/g, ' ')} bidding` : ''}`,
        optimizesFor: data.businessGoal,
        why: biddingRationale.join(' ') || null,
        whySource: 'platform',
      },
      audience: {
        adSets: isSearch
          ? keywordGroups.map((g) => ({ name: g.name, facts: [`Search intent: ${g.intent || 'general'}`, `Keywords: ${g.keywords.map((k) => k.text).slice(0, 8).join(', ')}${g.keywords.length > 8 ? ` (+${g.keywords.length - 8} more)` : ''}`, ...(g.landingPageReason ? [`Landing page: ${g.landingPageReason}`] : [])] }))
          : [{ name: 'Performance Max audience', facts: [`Search themes: ${(creative.searchThemes || []).slice(0, 10).join(', ') || 'none'}`, `Audience signals: ${creative.audienceSignalCount || 0}`] }],
        location: describeLocation(location),
        why: isSearch
          ? textList(keywordReport?.steps).slice(0, 6).join(' ') || 'Keyword groups come from the campaign plan or the business context and are checked against real search data.'
          : 'Performance Max finds its own audience; the search themes and audience signals are hints, not targeting.',
        whySource: 'platform',
      },
      creative: {
        ads: creative.items,
        why: reasoning.creativeWhy,
        whySource: 'ai',
        negativeKeywordsApplied: (negativeKeywords || []).length,
      },
      budget: {
        type: 'DAILY',
        amount: Number(data.budgetAmount),
        currency,
        strategy: bidding?.strategy || null,
        decidedBy: 'You chose the daily budget. Google campaigns use a single daily budget.',
        shares: [],
        why: biddingRationale.filter((r) => /budget/i.test(r)).join(' ') || null,
        whySource: 'platform',
      },
      dataUsed,
      risks,
    },
  };
};

module.exports = { buildGoogleDecisionRecord, REASONING_KEYS, describeLocation };
