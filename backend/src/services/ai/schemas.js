// JSON Schemas for generators whose output shape the rest of the pipeline depends on. A provider that supports enforced output (Gemini) is held to the shape, so
// a reply cannot come back with a missing key, a wrong type, or prose around it. Providers that cannot enforce a schema ignore it, and the prompt's own
// description of the shape still applies.
//
// Rules this file follows, because breaking them has real costs:
// - Only basic keywords (type, properties, required, items, enum), which every provider that accepts a schema understands.
// - A schema must name EVERY field the prompt asks for: Gemini writes only the fields a schema lists, so a field left out here is silently never produced.
// - `required` lists only what the code cannot work without; the rest may be omitted by the model, as the prompts already allow ("omit this field", "if anything").
// - No schema for a free-form object (the Meta campaign builder's `targeting`, whose inner shape varies): described as an empty object it would come back empty.
// - Values that a service validates against its own list (objectives, formats, ...) are passed in by that service, so this file never holds a second copy of a list.
const string = { type: 'string' };
const number = { type: 'number' };
const stringList = { type: 'array', items: string };
const enumOf = (values) => (Array.isArray(values) && values.length ? { type: 'string', enum: [...values] } : string);
const object = (properties, required = []) => ({ type: 'object', properties, required });
const list = (items) => ({ type: 'array', items });
const root = (properties, required = Object.keys(properties)) => object(properties, required);

// ------------------------------------------------------------------ social content

const hooks = root({ hooks: list(object({ type: string, text: string }, ['type', 'text'])) });

const captions = root({ captions: list(object({ platform: string, text: string, hashtags: stringList }, ['platform', 'text'])) });

const hookRewrite = root({ hook: string });

// The content judge: one scored entry per metric, the "generic" verdict, and (when the business has recent content to compare with) the list of repeats.
// metricKeys: the rubric's metric names. repeatKinds: the kinds of repeat the judge may name, or null when no repeat check is asked for.
const contentJudge = (metricKeys, repeatKinds = null) => {
  const metric = object({ score: number, reason: string, fix: string }, ['score', 'reason', 'fix']);
  const properties = {
    metrics: object(Object.fromEntries(metricKeys.map((k) => [k, metric])), [...metricKeys]),
    generic: object({ score: number, reason: string }, ['score', 'reason']),
  };
  const required = ['metrics', 'generic'];
  if (repeatKinds && repeatKinds.length) {
    properties.repeats = list(object({ index: { type: 'integer' }, kind: enumOf(repeatKinds) }, ['index', 'kind']));
    required.push('repeats');
  }
  return object(properties, required);
};

const adCopy = root({ variations: list(object({ primaryText: string, headline: string, description: string, cta: string })) });

const videoScript = root({
  hook: string,
  scenes: list(object({ visual: string, voiceover: string, duration: string }, ['visual', 'duration'])),
  cta: string,
  estimatedLength: string,
}, ['hook', 'scenes', 'cta']);

// ------------------------------------------------------------------ content calendar

const CALENDAR_ENTRY_FIELDS = {
  topic: string, objective: string, hook: string, cta: string, contentConcept: string, hashtags: stringList, bestTime: string,
};

// A whole calendar: entries with a date, pillar, platform and format on top of the fields a single entry has.
const calendarPlan = root({
  entries: list(object({ date: string, pillar: string, platform: string, format: string, ...CALENDAR_ENTRY_FIELDS }, ['date', 'platform', 'format', 'topic'])),
});

// One refreshed entry (date, pillar, platform and format stay as they were).
const calendarEntry = root(CALENDAR_ENTRY_FIELDS, ['topic']);

// ------------------------------------------------------------------ strategy and brand

const contentStrategy = root({
  contentMix: list(object({ pillar: string, percentage: number })),
  frequency: string,
  platformPlans: list(object({ platform: string, plan: string })),
  bestTimesToPost: list(object({ platform: string, times: string })),
  formatTypes: list(object({ pillar: string, formats: stringList })),
  repurposingPlan: string,
});

const contentPillars = root({ pillars: list(object({ name: string, description: string, objective: string, exampleTopics: stringList }, ['name', 'description', 'objective'])) });

const personas = root({
  personas: list(object({
    name: string,
    demographics: object({ ageRange: string, gender: string, location: string, occupation: string, incomeLevel: string }, []),
    goals: stringList, painPoints: stringList, desires: stringList, objections: stringList,
    buyingTriggers: stringList, buyingBarriers: stringList, preferredChannels: stringList, contentPreferences: stringList,
  }, ['name', 'goals', 'painPoints'])),
});

const brandVoice = root({
  tones: stringList, wordsToUse: stringList, wordsToAvoid: stringList, sentenceStyle: string, emotionalTone: string, formattingRules: stringList, alwaysRules: stringList, neverRules: stringList,
}, ['sentenceStyle', 'emotionalTone']);

// enums: { contentTypes, emotions, formats, archetypes } from the opportunity service's own lists
const contentOpportunities = ({ contentTypes, emotions, formats, archetypes } = {}) => root({
  opportunities: list(object({
    contentType: enumOf(contentTypes), audience: string, painPoint: string, insight: string, angle: string, desiredEmotion: enumOf(emotions),
    businessObjective: string, format: enumOf(formats), archetype: enumOf(archetypes), evidence: stringList,
  }, ['contentType', 'audience', 'painPoint', 'insight', 'angle'])),
});

// ------------------------------------------------------------------ campaigns

// The Meta campaign plan. objectives: the objectives the planner accepts.
const campaignPlan = (objectives) => root({
  recommendedObjective: enumOf(objectives),
  campaignStructure: string,
  budgetAllocation: list(object({ label: string, percentage: number })),
  audienceRecommendations: list(object({ name: string, description: string })),
  placements: string, creativeStrategy: string, testingStrategy: string, reasoning: string,
});

// Keyword groups, as the Google planner and the keyword proposal both ask for them. The service vets every value afterwards, so intent stays free text.
const keywordGroup = (matchTypes) => object({
  adGroupName: string, intent: string, keywords: list(object({ text: string, matchType: enumOf(matchTypes) }, ['text'])),
}, ['adGroupName', 'keywords']);

const googleKeywordGroups = (matchTypes) => root({ keywordGroups: list(keywordGroup(matchTypes)) });

const googleCampaignPlan = ({ channelTypes, matchTypes } = {}) => root({
  recommendedChannelType: enumOf(channelTypes),
  adGroupStructure: string,
  budgetAllocation: list(object({ label: string, percentage: number })),
  keywordGroups: list(keywordGroup(matchTypes)),
  adCopyStrategy: string, testingStrategy: string, reasoning: string,
});

// The AI review of a whole proposed campaign (campaignScorecard.service). areas: the judgments it may give.
const campaignReview = ({ areas } = {}) => root({
  areas: list(object({ area: enumOf(areas), verdict: enumOf(['good', 'concern']), note: string }, ['area', 'verdict', 'note'])),
  recommendations: stringList,
});

const reasoning = object({ creativeWhy: string, risks: stringList });

// A Google Search campaign's copy. snippet header and negative keyword intents are vetted by the service, so they stay free text.
const googleSearchCampaign = root({
  campaignName: string,
  decisionReasoning: reasoning,
  negativeKeywordCandidates: list(object({ term: string, intent: string, reason: string }, ['term'])),
  callouts: stringList,
  structuredSnippet: object({ header: string, values: stringList }, ['header', 'values']),
  adGroups: list(object({ name: string, headlines: stringList, descriptions: stringList, path1: string, audienceKeywords: stringList }, ['name', 'headlines', 'descriptions'])),
}, ['campaignName', 'adGroups']);

const googlePmaxCampaign = root({
  campaignName: string, decisionReasoning: reasoning, headlines: stringList, longHeadlines: stringList, descriptions: stringList, searchThemes: stringList,
}, ['campaignName', 'headlines', 'longHeadlines', 'descriptions']);

const googleCopySuggestions = root({ suggestions: stringList });

const googleConversionPick = root({ actionId: string, reasoning: string });

module.exports = {
  hooks, captions, hookRewrite, contentJudge, adCopy, videoScript,
  calendarPlan, calendarEntry,
  contentStrategy, contentPillars, personas, brandVoice, contentOpportunities,
  campaignPlan, campaignReview, googleKeywordGroups, googleCampaignPlan, googleSearchCampaign, googlePmaxCampaign, googleCopySuggestions, googleConversionPick,
};
